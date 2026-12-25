import { defineRule, type Context, type ESTree, type Scope } from '@oxlint/plugins';
import * as Option from 'effect/Option';
import { posix } from 'node:path';

import { getPropertyName, unwrapExpression } from '../utils.ts';

const WORKER_SOURCE_PATTERN = /^(.*?(?:^|\/))apps\/[^/]+\/src\//u;
const TEST_FILE_PATTERN = /\.(?:test|spec)\.[cm]?[jt]sx?$/u;
const CONSOLE_CANDIDATE_PATTERN = /\b(?:console|globalThis|window|self)\b/u;
const CONSOLE_MODULES = new Set(['console', 'node:console']);
const GLOBAL_OBJECTS = new Set(['globalThis', 'window', 'self']);
const EXPRESSION_WRAPPERS = new Set([
	'ChainExpression',
	'ParenthesizedExpression',
	'TSNonNullExpression',
	'TSAsExpression',
	'TSTypeAssertion'
]);

const MESSAGE =
	'Call `console.<method>` directly with one plain object literal (no spreads, computed keys, getters, or methods) ending in `satisfies LogEvent` imported from `packages/worker-observability/log-event.ts`, so error text cannot reach the logs. Add new events to that type.';

const resolveVariable = (scope: Scope | null, name: string) => {
	let current = scope;
	while (current) {
		const variable = current.set.get(name);
		if (variable) return variable;
		current = current.upper;
	}
	return null;
};

const isUnshadowedGlobal = (sourceCode: Context['sourceCode'], node: ESTree.Node, name: string) => {
	if (node.type !== 'Identifier' || node.name !== name) return false;
	const variable = resolveVariable(sourceCode.getScope(node), name);
	return variable === null || variable.defs.length === 0;
};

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

const isInsideTypeQuery = (node: ESTree.Node): boolean => {
	let current: ESTree.Node | null | undefined = node.parent;
	while (current) {
		if (current.type === 'TSTypeQuery') return true;
		current = current.parent;
	}
	return false;
};

const hasConsolePattern = (pattern: ESTree.Node): boolean =>
	pattern.type === 'ObjectPattern' &&
	pattern.properties.some(
		(property) =>
			property.type === 'RestElement' ||
			Option.exists(getPropertyName(property.key), (name) => name === 'console')
	);

export default defineRule({
	meta: {
		type: 'problem',
		docs: {
			description: 'Require every log line of a Worker to be an object checked against LogEvent.'
		}
	},
	create(context) {
		if (TEST_FILE_PATTERN.test(context.filename)) return {};
		const normalizedFilename = context.filename.replaceAll('\\', '/');
		const match = WORKER_SOURCE_PATTERN.exec(normalizedFilename);
		if (!match) return {};

		const repoPrefix = match[1] ?? '';
		const fileDir = posix.dirname(normalizedFilename);
		const canonicalLogEventPaths = new Set([
			`${repoPrefix}packages/worker-observability/log-event.js`,
			`${repoPrefix}packages/worker-observability/log-event.ts`
		]);

		const { sourceCode } = context;
		if (!CONSOLE_CANDIDATE_PATTERN.test(sourceCode.text)) return {};
		const reported = new Set<ESTree.Node>();
		const reportOnce = (node: ESTree.Node) => {
			if (reported.has(node)) return;
			reported.add(node);
			context.report({ node, message: MESSAGE });
		};

		const isCanonicalLogEventRef = (typeRef: ESTree.TSTypeReference): boolean => {
			if (typeRef.typeArguments || typeRef.typeName.type !== 'Identifier') return false;
			const variable = resolveVariable(
				sourceCode.getScope(typeRef.typeName),
				typeRef.typeName.name
			);
			if (!variable || variable.defs.length !== 1) return false;
			const def = variable.defs[0];
			if (!def || def.type !== 'ImportBinding' || def.node.type !== 'ImportSpecifier') return false;
			if (!Option.exists(getPropertyName(def.node.imported), (name) => name === 'LogEvent'))
				return false;
			if (def.parent?.type !== 'ImportDeclaration') return false;
			const source = def.parent.source.value;
			if (typeof source !== 'string' || !source.startsWith('.')) return false;
			return canonicalLogEventPaths.has(posix.normalize(`${fileDir}/${source}`));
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

		const checkGlobalObjectUsage = (globalId: ESTree.Node) => {
			const wrappedGlobal = climbWrappers(globalId);
			const parent = wrappedGlobal.parent;
			if (!parent) return;
			if (
				parent.type === 'MemberExpression' &&
				parent.object === wrappedGlobal &&
				Option.exists(getPropertyName(parent.property), (name) => name === 'console')
			) {
				checkConsoleUsage(parent);
				return;
			}
			if (
				parent.type === 'VariableDeclarator' &&
				parent.init === wrappedGlobal &&
				hasConsolePattern(parent.id)
			) {
				reportOnce(parent);
				return;
			}
			if (
				(parent.type === 'AssignmentExpression' || parent.type === 'AssignmentPattern') &&
				parent.right === wrappedGlobal &&
				hasConsolePattern(parent.left)
			) {
				reportOnce(parent);
			}
		};

		return {
			ImportDeclaration(node) {
				if (
					node.importKind !== 'type' &&
					typeof node.source.value === 'string' &&
					CONSOLE_MODULES.has(node.source.value)
				)
					reportOnce(node);
			},
			Program() {
				const globalScope = sourceCode.scopeManager.globalScope;
				if (!globalScope) return;
				const references = [
					...globalScope.through,
					...globalScope.variables
						.filter((variable) => variable.defs.length === 0)
						.flatMap((variable) => variable.references)
				];
				for (const reference of references) {
					const identifier = reference.identifier;
					if (isInsideTypeQuery(identifier)) continue;
					if (identifier.name === 'console') checkConsoleUsage(identifier);
					else if (GLOBAL_OBJECTS.has(identifier.name)) checkGlobalObjectUsage(identifier);
				}
			}
		};
	}
});
