/**
 * What a Worker may log. Error text, names and codes from a provider can carry customer data,
 * so no event has a field for them. `kofra/require-log-event` makes every log line use this type.
 */
export type LogEvent = { requestId: string | undefined } & (
	| { event: 'request_failed'; route: string | null | undefined; status: 500 }
	| { event: 'payment_provider_refused'; status: number }
	| { event: 'tenant0-error'; problemId: string; status: number | undefined }
	| { event: 'access-denied'; reason: string }
	| { event: 'console-unconfigured'; setting: string | null }
	| { event: 'waitlist_daily_send_cap' | 'waitlist_signup_failed' }
);
