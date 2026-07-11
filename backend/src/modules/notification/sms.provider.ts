import { logger } from "../../config/logger.config";

export const smsProvider = {
  /**
   * Dispatches an SMS via Twilio or another mock provider.
   * Currently mocked to log only since Twilio requires actual credentials.
   */
  async sendSMS(options: { to: string; body: string }): Promise<void> {
    try {
      // If we had twilio:
      // const client = require('twilio')(env.TWILIO_SID, env.TWILIO_AUTH_TOKEN);
      // await client.messages.create({ body: options.body, from: env.TWILIO_FROM, to: options.to });

      logger.info({ to: options.to, body: options.body }, "SMS successfully dispatched (MOCK Twilio)");
    } catch (error) {
      logger.error({ error, to: options.to }, "Failed to send SMS");
      throw error;
    }
  },
};
