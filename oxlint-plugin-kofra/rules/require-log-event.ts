import { defineRule, type Context, type ESTree, type Scope } from '@oxlint/plugins';
import * as Option from 'effect/Option';
import { existsSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';

import { getPropertyName, unwrapExpression } from '../utils.ts';

const WORKER_SOURCE_CANDIDATE = /(?:^|\/)apps\/[^/]+\/src\//u;
const WORKER_SOURCE_RELATIVE = /^apps\/[^/]+\/src\//u;
const TEST_FILE_PATTERN = /\.(?:test|spec)\.[cm]?[jt]sx?$/u;
const CONSOLE_CANDIDATE_PATTERN = /\\|\b(?:console|globalThis|window|self)\b/u;
const CONSOLE_MODULES = new Set(['console', 'node:console']);
const GLOBAL_OBJECTS = new Set(['globalThis', 'window', 'self']);
const EXPRESSION_WRAPPERS = new Set([
	'ChainExpression',
	'ParenthesizedExpression',
	'TSNonNullExpression',
	'TSAsExpression',
	'TSTypeAssertion'
]);
const TYPE_ONLY_DEF_NODES = new Set([
	'TSTypeAliasDeclaration',
	'TSInterfaceDeclaration',
	'TSTypeParameter'
]);
const DUAL_NAMESPACE_DEF_NODES = new Set([
	'ClassDeclaration',
	'TSEnumDeclaration',
	'TSModuleDeclaration'
]);
const IMPORT_DEF_NODES = new Set([
	'ImportSpecifier',
	'ImportDefaultSpecifier',
	'ImportNamespaceSpecifier'
]);

const MESSAGE =
	'Call `console.<method>` directly with one plain object literal (no spreads, computed keys, getters, or methods) ending in `satisfies LogEvent` imported from `packages/worker-observability/log-event.ts`, so error text cannot reach the logs. Add new events to that type.';

const rootMarkerCache = new Map<string, string | null>();

const toPosix = (filePath: string) => filePath.replaceAll('\\', '/');

const isWithin = (rootPosix: string, filePosix: string) => {
	const rel = posix.relative(rootPosix, filePosix);
	return rel !== '' && !rel.startsWith('..') && !posix.isAbsolute(rel);
};

const findUp = (startDir: string, markers: ReadonlyArray<string>): string | null => {
	const cacheKey = `${markers.join(',')}\0${startDir}`;
	if (rootMarkerCache.has(cacheKey)) return rootMarkerCache.get(cacheKey) ?? null;
	let current = startDir;
	for (;;) {
		if (markers.some((marker) => existsSync(join(current, marker)))) {
			const found = toPosix(current);
			rootMarkerCache.set(cacheKey, found);
			return found;
		}
		const parent = dirname(current);
		if (parent === current) {
			rootMarkerCache.set(cacheKey, null);
			return null;
		}
		current = parent;
	}
};

const resolveWorkerRepoRoot = (filename: string, cwd: string): string | null => {
	if (TEST_FILE_PATTERN.test(filename)) return null;
	const normalizedFile = toPosix(filename);
	if (!WORKER_SOURCE_CANDIDATE.test(normalizedFile)) return null;
	if (!posix.isAbsolute(normalizedFile)) {
		return WORKER_SOURCE_RELATIVE.test(normalizedFile) ? '' : null;
	}
	const normalizedCwd = toPosix(cwd);
	if (isWithin(normalizedCwd, normalizedFile)) {
		const workspaceRoot = findUp(cwd, ['pnpm-workspace.yaml']);
		const root =
			workspaceRoot && isWithin(workspaceRoot, normalizedFile) ? workspaceRoot : normalizedCwd;
		return WORKER_SOURCE_RELATIVE.test(posix.relative(root, normalizedFile)) ? root : null;
	}
	const repoMarkerRoot = findUp(dirname(filename), ['pnpm-workspace.yaml', '.git']);
	if (repoMarkerRoot) {
		return WORKER_SOURCE_RELATIVE.test(posix.relative(repoMarkerRoot, normalizedFile))
			? repoMarkerRoot
			: null;
	}
	const configRoot = findUp(dirname(filename), ['.oxlintrc.json']);
	if (configRoot) {
		const relFromConfig = posix.relative(configRoot, normalizedFile);
		const nested = /^(.*(?:^|\/))apps\/[^/]+\/src\//u.exec(relFromConfig);
		if (!nested) return null;
		const nestedPrefix = (nested[1] ?? '').replace(/\/$/u, '');
		return nestedPrefix === '' ? configRoot : posix.join(configRoot, nestedPrefix);
	}
	const fallback = /^(.*(?:^|\/))apps\/[^/]+\/src\//u.exec(normalizedFile);
	return fallback ? (fallback[1] ?? '').replace(/\/$/u, '') : null;
};

const hasDeclareFlag = (node: ESTree.Node | null | undefined): boolean =>
	Boolean(node && 'declare' in node && node.declare === true);

const isInsideAmbientNamespace = (node: ESTree.Node | null | undefined): boolean => {
	let current: ESTree.Node | null | undefined = node;
	while (current) {
		if (current.type === 'TSModuleDeclaration' && hasDeclareFlag(current)) return true;
		current = current.parent;
	}
	return false;
};

type ScopeVariable = Scope['variables'][number];
type ScopeDefinition = ScopeVariable['defs'][number];

const isAmbientDefinition = (def: ScopeDefinition): boolean =>
	def.node.type === 'TSDeclareFunction' ||
	hasDeclareFlag(def.node) ||
	hasDeclareFlag(def.parent) ||
	isInsideAmbientNamespace(def.parent ?? def.node);

const isTypeOnlyImportDefinition = (def: ScopeDefinition): boolean => {
	if (!IMPORT_DEF_NODES.has(def.node.type)) return false;
	if (def.parent?.type === 'ImportDeclaration' && def.parent.importKind === 'type') return true;
	return def.node.type === 'ImportSpecifier' && def.node.importKind === 'type';
};

const isInstantiatedNamespace = (
	node: ESTree.TSModuleDeclaration | ESTree.TSGlobalDeclaration
): boolean => {
	if (hasDeclareFlag(node) || !node.body) return false;
	return node.body.body.some((statement) => {
		const inner = statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement;
		if (!inner) return false;
		if (
			inner.type === 'TSTypeAliasDeclaration' ||
			inner.type === 'TSInterfaceDeclaration' ||
			inner.type === 'TSDeclareFunction'
		)
			return false;
		if (inner.type === 'TSModuleDeclaration') return isInstantiatedNamespace(inner);
		return !hasDeclareFlag(inner);
	});
};

const isTypeDefinition = (def: ScopeDefinition): boolean =>
	TYPE_ONLY_DEF_NODES.has(def.node.type) ||
	DUAL_NAMESPACE_DEF_NODES.has(def.node.type) ||
	IMPORT_DEF_NODES.has(def.node.type);

const isRuntimeValueDefinition = (def: ScopeDefinition): boolean => {
	if (def.type === 'ImplicitGlobalVariable') return false;
	if (TYPE_ONLY_DEF_NODES.has(def.node.type)) return false;
	if (isTypeOnlyImportDefinition(def)) return false;
	if (def.node.type === 'TSModuleDeclaration') return isInstantiatedNamespace(def.node);
	if (isAmbientDefinition(def)) return false;
	return true;
};

const resolveTypeDefinitions = (scope: Scope | null, name: string): ScopeDefinition[] => {
	let current = scope;
	while (current) {
		const variable = current.set.get(name);
		if (variable) {
			const typeDefs = variable.defs.filter(isTypeDefinition);
			if (typeDefs.length > 0) return typeDefs;
		}
		current = current.upper;
	}
	return [];
};

const resolveRuntimeValueVariable = (scope: Scope | null, name: string): ScopeVariable | null => {
	let current = scope;
	while (current) {
		const variable = current.set.get(name);
		if (variable && variable.defs.some(isRuntimeValueDefinition)) return variable;
		current = current.upper;
	}
	return null;
};

const isUnshadowedGlobal = (sourceCode: Context['sourceCode'], node: ESTree.Node, name: string) =>
	node.type === 'Identifier' &&
	node.name === name &&
	resolveRuntimeValueVariable(sourceCode.getScope(node), name) === null;

const isGlobalMethodCall = (
	sourceCode: Context['sourceCode'],
	callee: unknown,
	object: string,
	method: string
) =>
	Option.exists(
		unwrapExpression(callee),
		(expression) =>
			expression.type === 'MemberExpression' &&
			Option.exists(unwrapExpression(expression.object), (target) =>
				isUnshadowedGlobal(sourceCode, target, object)
			) &&
			Option.exists(getPropertyName(expression.property), (name) => name === method)
	);

const isPlainProperty = (property: ESTree.ObjectPropertyKind) =>
	property.type === 'Property' &&
	!property.computed &&
	property.kind === 'init' &&
	!property.method;

const climbWrappers = (node: ESTree.Node): ESTree.Node => {
	let current = node;
	while (current.parent && EXPRESSION_WRAPPERS.has(current.parent.type)) {
		current = current.parent;
	}
	return current;
};

const isTypeOnlyPosition = (node: ESTree.Node): boolean => {
	let child: ESTree.Node = node;
	let parent: ESTree.Node | null | undefined = node.parent;
	while (parent) {
		if (
			parent.type === 'TSTypeQuery' ||
			parent.type === 'TSQualifiedName' ||
			parent.type === 'TSImportType' ||
			parent.type === 'TSInterfaceHeritage'
		)
			return true;
		if (parent.type === 'TSTypeReference' && parent.typeName === child) return true;
		if (
			parent.type === 'ExportSpecifier' &&
			(parent.exportKind === 'type' ||
				(parent.parent?.type === 'ExportNamedDeclaration' && parent.parent.exportKind === 'type'))
		)
			return true;
		if (
			('typeAnnotation' in parent && parent.typeAnnotation === child) ||
			('typeArguments' in parent && parent.typeArguments === child) ||
			('typeParameters' in parent && parent.typeParameters === child) ||
			('returnType' in parent && parent.returnType === child)
		)
			return true;
		child = parent;
		parent = parent.parent;
	}
	return false;
};

export default defineRule({
	meta: {
		type: 'problem',
		docs: {
			description: 'Require every log line of a Worker to be an object checked against LogEvent.'
		}
	},
	create(context) {
		const repoRoot = resolveWorkerRepoRoot(context.filename, context.cwd);
		if (repoRoot === null) return {};

		const { sourceCode } = context;
		if (!CONSOLE_CANDIDATE_PATTERN.test(sourceCode.text)) return {};

		const fileDir = posix.dirname(toPosix(context.filename));
		const canonicalLogEventPaths = new Set([
			repoRoot === ''
				? 'packages/worker-observability/log-event.js'
				: posix.join(repoRoot, 'packages/worker-observability/log-event.js'),
			repoRoot === ''
				? 'packages/worker-observability/log-event.ts'
				: posix.join(repoRoot, 'packages/worker-observability/log-event.ts')
		]);

		const reported = new Set<ESTree.Node>();
		const reportOnce = (node: ESTree.Node) => {
			if (reported.has(node)) return;
			reported.add(node);
			context.report({ node, message: MESSAGE });
		};

		const isCanonicalLogEventRef = (typeRef: ESTree.TSTypeReference): boolean => {
			if (typeRef.typeArguments || typeRef.typeName.type !== 'Identifier') return false;
			const typeDefs = resolveTypeDefinitions(
				sourceCode.getScope(typeRef.typeName),
				typeRef.typeName.name
			);
			if (typeDefs.length !== 1) return false;
			const def = typeDefs[0];
			if (!def || def.type !== 'ImportBinding' || def.node.type !== 'ImportSpecifier') return false;
			if (!Option.exists(getPropertyName(def.node.imported), (name) => name === 'LogEvent'))
				return false;
			if (def.parent?.type !== 'ImportDeclaration') return false;
			const source = def.parent.source.value;
			if (typeof source !== 'string' || !source.startsWith('.')) return false;
			return canonicalLogEventPaths.has(posix.normalize(posix.join(fileDir, source)));
		};

		const isLogEvent = (node: unknown): boolean =>
			Option.exists(unwrapExpression(node), (entry) => {
				if (
					entry.type === 'CallExpression' &&
					isGlobalMethodCall(sourceCode, entry.callee, 'JSON', 'stringify')
				)
					return entry.arguments.length === 1 && isLogEvent(entry.arguments[0]);
				return (
					entry.type === 'TSSatisfiesExpression' &&
					entry.typeAnnotation.type === 'TSTypeReference' &&
					isCanonicalLogEventRef(entry.typeAnnotation) &&
					entry.expression.type === 'ObjectExpression' &&
					entry.expression.properties.every(isPlainProperty)
				);
			});

		const checkConsoleUsage = (consoleExpr: ESTree.Node) => {
			const wrappedConsole = climbWrappers(consoleExpr);
			const member = wrappedConsole.parent;
			if (!member || member.type !== 'MemberExpression' || member.object !== wrappedConsole) {
				reportOnce(consoleExpr);
				return;
			}
			const wrappedMember = climbWrappers(member);
			const call = wrappedMember.parent;
			if (!call || call.type !== 'CallExpression' || call.callee !== wrappedMember) {
				reportOnce(member);
				return;
			}
			if (call.arguments.length === 1 && isLogEvent(call.arguments[0])) return;
			reportOnce(call);
		};

		const checkConsoleModuleSource = (
			node: ESTree.ImportDeclaration | ESTree.ExportNamedDeclaration | ESTree.ExportAllDeclaration
		) => {
			const kind = node.type === 'ImportDeclaration' ? node.importKind : node.exportKind;
			if (kind === 'type') return;
			const source = node.source?.value;
			if (typeof source === 'string' && CONSOLE_MODULES.has(source)) reportOnce(node);
		};

		return {
			ImportDeclaration: checkConsoleModuleSource,
			ExportNamedDeclaration: checkConsoleModuleSource,
			ExportAllDeclaration: checkConsoleModuleSource,
			Program() {
				const { globalScope, scopes } = sourceCode.scopeManager;
				if (!globalScope) return;

				const pendingGlobalObjects: ESTree.Node[] = [];
				const visitedGlobalExprs = new Set<ESTree.Node>();
				const visitedGlobalVars = new Set<ScopeVariable>();

				const enqueueGlobalExpr = (expr: ESTree.Node) => {
					if (visitedGlobalExprs.has(expr)) return;
					visitedGlobalExprs.add(expr);
					pendingGlobalObjects.push(expr);
				};

				const enqueueGlobalAlias = (scope: Scope | null, name: string) => {
					const variable = resolveRuntimeValueVariable(scope, name);
					if (!variable || visitedGlobalVars.has(variable)) return;
					visitedGlobalVars.add(variable);
					for (const reference of variable.references) {
						if (!reference.isRead() || isTypeOnlyPosition(reference.identifier)) continue;
						enqueueGlobalExpr(reference.identifier);
					}
				};

				const checkGlobalPattern = (pattern: ESTree.Node, reportTarget: ESTree.Node) => {
					if (pattern.type === 'AssignmentPattern') {
						checkGlobalPattern(pattern.left, reportTarget);
						return;
					}
					if (pattern.type === 'Identifier') {
						enqueueGlobalAlias(sourceCode.getScope(pattern), pattern.name);
						return;
					}
					if (pattern.type !== 'ObjectPattern') return;
					for (const property of pattern.properties) {
						if (property.type === 'RestElement') {
							reportOnce(reportTarget);
							continue;
						}
						const name = getPropertyName(property.key);
						if (Option.isNone(name)) continue;
						if (name.value === 'console') {
							reportOnce(reportTarget);
						} else if (GLOBAL_OBJECTS.has(name.value)) {
							checkGlobalPattern(property.value, reportTarget);
						}
					}
				};

				const seenReferences = new Set<ESTree.Node>();
				const visitRuntimeGlobalRef = (identifier: ESTree.Node) => {
					if (
						identifier.type !== 'Identifier' ||
						seenReferences.has(identifier) ||
						isTypeOnlyPosition(identifier)
					)
						return;
					seenReferences.add(identifier);
					if (identifier.name === 'console') checkConsoleUsage(identifier);
					else if (GLOBAL_OBJECTS.has(identifier.name)) enqueueGlobalExpr(identifier);
				};

				for (const reference of globalScope.through) {
					visitRuntimeGlobalRef(reference.identifier);
				}

				for (const scope of scopes) {
					for (const variable of scope.variables) {
						if (variable.name !== 'console' && !GLOBAL_OBJECTS.has(variable.name)) continue;
						if (resolveRuntimeValueVariable(scope, variable.name) !== null) continue;
						for (const reference of variable.references) {
							visitRuntimeGlobalRef(reference.identifier);
						}
					}
				}

				while (pendingGlobalObjects.length > 0) {
					const current = pendingGlobalObjects.pop();
					if (!current) continue;
					const wrapped = climbWrappers(current);
					const parent = wrapped.parent;
					if (!parent) continue;
					if (parent.type === 'MemberExpression' && parent.object === wrapped) {
						const name = getPropertyName(parent.property);
						if (Option.exists(name, (prop) => prop === 'console')) {
							checkConsoleUsage(parent);
						} else if (Option.exists(name, (prop) => GLOBAL_OBJECTS.has(prop))) {
							enqueueGlobalExpr(parent);
						}
						continue;
					}
					if (parent.type === 'VariableDeclarator' && parent.init === wrapped) {
						checkGlobalPattern(parent.id, parent);
						continue;
					}
					if (
						(parent.type === 'AssignmentExpression' || parent.type === 'AssignmentPattern') &&
						parent.right === wrapped
					) {
						checkGlobalPattern(parent.left, parent);
					}
				}
			}
		};
	}
});
