export interface PushPublicKeyRes {
  publicKey: string | null;
}

export interface PushSubscriptionReq {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
}
