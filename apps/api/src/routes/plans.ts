// GET /v1/plans: the paid API's plans and prices from config/pricing.json (decision 0060) and the contract that takes
// payment for them, config/mainnet.json `kawal.plans`, null until it is deployed. The MCP tool kawal_plans answers
// from here. Config only: nothing is read from the chain.
import type { FastifyInstance } from 'fastify';
import type { Config } from '../config.js';

export function registerPlans(app: FastifyInstance, config: Config): void {
  const { currency, period, plans } = config.pricing;
  const answer = { chainId: config.mainnet.chainId, currency, period, plans, contract: config.mainnet.kawal.plans };
  app.get('/v1/plans', async (_req, reply) => {
    reply.header('access-control-allow-origin', '*');
    return answer;
  });
}
