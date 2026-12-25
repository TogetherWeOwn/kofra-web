export function supportReference(value: unknown): string | undefined {
	return typeof value === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(value) ? value : undefined;
}

export function responseReference(headers: Headers): string | undefined {
	return (
		supportReference(headers.get('x-amz-request-id')) ?? supportReference(headers.get('cf-ray'))
	);
}

export function apiResponseReference(headers: Headers): string | undefined {
	return responseReference(headers) ?? supportReference(headers.get('kofra-request-id'));
}

export function sdkErrorResponse(response: Response): Response {
	if (response.ok) return response;
	const reference = responseReference(response.headers);
	if (!reference) return response;

	return new ResponseWithReference(response, reference);
}

class ResponseWithReference extends Response {
	constructor(
		response: Response,
		private readonly reference: string
	) {
		super(response.body, response);
		this.headers.set('kofra-request-id', reference);
	}

	override async text(): Promise<string> {
		const text = await super.text();
		try {
			const problem: unknown = JSON.parse(text);
			if (
				problem &&
				typeof problem === 'object' &&
				'code' in problem &&
				typeof problem.code === 'string'
			)
				return JSON.stringify({ ...problem, request_id: this.reference });
		} catch {}
		return text;
	}
}
