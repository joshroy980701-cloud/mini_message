declare module "web-push" {
  namespace webpush {
    export interface PushSubscription {
      endpoint: string;
      keys: {
        p256dh: string;
        auth: string;
      };
    }

    export interface RequestOptions {
      TTL?: number;
      urgency?: "very-low" | "low" | "normal" | "high";
      topic?: string;
      headers?: Record<string, string>;
    }

    export function setVapidDetails(
      subject: string,
      publicKey: string,
      privateKey: string
    ): void;

    export function sendNotification(
      subscription: PushSubscription,
      payload?: string | Buffer | null,
      options?: RequestOptions
    ): Promise<unknown>;
  }

  export default webpush;
}
