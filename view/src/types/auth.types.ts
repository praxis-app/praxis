export interface SignUpReq {
  email: string;
  name?: string;
  password: string;
  inviteToken?: string;
}

export interface LoginReq {
  email: string;
  password: string;
}

export interface AuthRes {
  access_token: string;
}

export interface SsoStatusRes {
  enabled: boolean;
}

export interface StartSsoRes {
  authorizationUrl: string;
  flowToken: string;
}

export interface CompleteSsoReq {
  code: string;
  state: string;
  flowToken: string;
}
