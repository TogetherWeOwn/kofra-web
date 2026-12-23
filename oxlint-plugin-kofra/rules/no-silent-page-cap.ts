import { defineRule, type ESTree } from '@oxlint/plugins';

import { isIdentifier, unwrapExpression } from '../utils.ts';

const TEST_FILE_PATTERN = /\.(?:test|spec)\.[cm]?[jt]sx?$/u;
const NEXT_CURSOR = /^next(?:$|[_A-Z])/u;
const FUNCTIONS = new Set(['ArrowFunctionExpression', 'FunctionExpression', 'FunctionDeclaration']);
const BREAK_OWNERS = new Set([
	'ForStatement',
	'ForInStatement',
	'ForOfStatement',
	'WhileStatement',
	'DoWhileStatement',
	'SwitchStatement'
]);

const MESSAGE =
	'This loop stops at a page cap, and `break` sends the end of the list to the same code as the cap, so a cut-short list looks whole. `return` the list at its end, and after the loop throw, return null or mark the result incomplete, as `latestEvents` (apps/console/src/lib/server/lists.ts) does.';

const isNode = (value: unknown): value is ESTree.Node =>
	typeof value === 'object' && value !== null && 'type' in value && typeof value.type === 'string';

const descendants = (node: unknown, skip: ReadonlySet<string>): ESTree.Node[] => {
	if (Array.isArray(node)) return node.flatMap((child) => descendants(child, skip));
	if (!isNode(node) || FUNCTIONS.has(node.type) || skip.has(node.type)) return [];
	return [
		node,
		...Object.entries(node).flatMap(([key, value]) =>
			key === 'parent' ? [] : descendants(value, skip)
		)
	];
};

const takesNextCursor = (node: ESTree.Node): boolean =>
	node.type === 'AssignmentExpression' &&
	isIdentifier(unwrapExpression(node.left)) &&
	descendants(node.right, new Set()).some(
		(child) => child.type === 'Identifier' && NEXT_CURSOR.test(child.name)
	);

export default defineRule({
	meta: {
		type: 'problem',
		docs: {
			description:
				'Disallow `break` in a page-capped cursor loop, where it hides that the cap cut the list short.'
		}
	},
	create(context) {
		if (TEST_FILE_PATTERN.test(context.filename)) return {};

		return {
			ForStatement(node) {
				if (!node.test || !node.update) return;
				if (!descendants(node.body, new Set()).some(takesNextCursor)) return;
				for (const child of descendants(node.body, BREAK_OWNERS))
					if (child.type === 'BreakStatement') context.report({ node: child, message: MESSAGE });
			}
		};
	}
});
