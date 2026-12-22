import { defineRule } from '@oxlint/plugins';
import * as Option from 'effect/Option';

import { getPropertyName, isIdentifier, unwrapExpression } from '../utils.ts';

const WORKER_SOURCE_PATTERN = /(?:^|[/\\])apps[/\\][^/\\]+[/\\]src[/\\]/u;
const TEST_FILE_PATTERN = /\.(?:test|spec)\.[cm]?[jt]sx?$/u;

const MESSAGE =
	'Log one object literal, without spreads, that ends in `satisfies LogEvent` (packages/worker-observability/log-event.ts), so error text cannot reach the logs. A new event goes in that type.';

const isMethodCall = (callee: unknown, object: string, method?: string) =>
	Option.exists(
		unwrapExpression(callee),
		(expression) =>
			expression.type === 'MemberExpression' &&
			isIdentifier(unwrapExpression(expression.object), object) &&
			(method === undefined ||
				Option.exists(getPropertyName(expression.property), (name) => name === method))
	);

const isLogEvent = (node: unknown): boolean =>
	Option.exists(unwrapExpression(node), (entry) => {
		if (entry.type === 'CallExpression' && isMethodCall(entry.callee, 'JSON', 'stringify'))
			return entry.arguments.length === 1 && isLogEvent(entry.arguments[0]);
		return (
			entry.type === 'TSSatisfiesExpression' &&
			entry.typeAnnotation.type === 'TSTypeReference' &&
			isIdentifier(Option.some(entry.typeAnnotation.typeName), 'LogEvent') &&
			entry.expression.type === 'ObjectExpression' &&
			entry.expression.properties.every((property) => property.type === 'Property')
		);
	});

export default defineRule({
	meta: {
		type: 'problem',
		docs: {
			description: 'Require every log line of a Worker to be an object checked against LogEvent.'
		}
	},
	create(context) {
		if (!WORKER_SOURCE_PATTERN.test(context.filename)) return {};
		if (TEST_FILE_PATTERN.test(context.filename)) return {};

		return {
			CallExpression(node) {
				if (!isMethodCall(node.callee, 'console')) return;
				if (node.arguments.length === 1 && isLogEvent(node.arguments[0])) return;
				context.report({ node, message: MESSAGE });
			}
		};
	}
});
