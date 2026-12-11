export type SignInState = 'signed_in' | 'second_step';
export interface IssuedSession {
	token: string;
	expires_at: string;
}
export interface SignInAnswer {
	state: SignInState;
	session: IssuedSession;
}

export interface User {
	id: string;
	name: string;
	email: string;
	email_verified: boolean;
	totp: boolean;
	passkeys: number;
	recovery_codes_left: number;
	created_at: string;
}
export interface SessionInfo {
	id: string;
	stage: 'full' | 'second_step';
	level: 1 | 2;
	step_at: string;
	expires_at: string;
}
export interface WorkspaceSummary {
	id: string;
	name: string;
	role: 'owner' | 'admin' | 'billing' | 'member' | 'viewer';
	state: 'setting_up' | 'active';
}
export interface Resolved {
	user: User;
	session: SessionInfo;
	workspaces: WorkspaceSummary[];
	csrf: string;
	needs: null | 'second_step' | 'verify_email' | 'workspace';
}
export interface SessionRow {
	id: string;
	current: boolean;
	created_at: string;
	last_seen_at: string;
	user_agent: string;
	country: string | null;
}
export interface SecurityEvent {
	at: string;
	kind: string;
	user_agent: string;
	country: string | null;
}

export interface Upstream {
	fetch(req: Request): Promise<Response>;
}

export interface SignupInput {
	invite?: string;
	legal_version?: string;
	email: string;
	name: string;
	password: string;
	turnstile?: string;
}

export interface VerifyAnswer {
	state: 'verified';
	what: 'address' | 'email_changed';
}

export interface Passkey {
	id: string;
	name: string;
	created_at: string;
	last_used_at: string | null;
	synced: boolean;
}

export interface PasskeyChallenge<Options> {
	challenge_id: string;
	options: Options;
}

export interface PasskeyAssertion {
	challenge_id: string;
	credential: RegistrationResponseJSON | AuthenticationResponseJSON;
}
