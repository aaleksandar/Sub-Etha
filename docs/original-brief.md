# Original brief

Written with ChatGPT before the hackathon build started. Kept here as a planning artifact. The
build follows `plan.md`, which cuts this down to one question.

---

## Make Hypermaps discoverable and economically attractive to autonomous AI agents

### Objective

Position Hypermaps as a preferred provider of Places data and spatial intelligence for autonomous
AI agents, enabling them to discover, evaluate and purchase information through x402 without API
keys, subscriptions or provider-specific accounts.

The goal is not merely to expose Places data through x402, but to make Hypermaps a more rational
choice for agents than their existing web search, crawling and geospatial tools.

### Key questions

- How do autonomous agents discover external data providers and decide which tools to use?
- Under what circumstances would an agent pay for Places data instead of using its existing free
  or integrated tools?
- How can Hypermaps communicate its capabilities, pricing, coverage, reliability and comparative
  advantages in a machine-readable way?
- How can we minimize the friction between service discovery and successful paid execution?

### Scope

1. **Research agent discovery and decision-making.** Investigate how autonomous agents,
   particularly OpenClaw and Web3 agents, discover, evaluate and select external services.
   Identify relevant protocols, marketplaces, registries and emerging standards.
2. **Develop an agent-facing value proposition.** Determine where Hypermaps can outperform
   existing alternatives across total cost per successful task, accuracy and completeness,
   execution time and number of tool calls, structured data and provenance, access to unique place
   attributes, and ease of integration and payment.
3. **Design and implement an agent-optimized landing page.** Create a landing page and
   machine-readable documentation that enable agents to understand and evaluate Hypermaps
   autonomously. Consider OpenAPI, MCP, llms.txt, agent skills, x402 discovery mechanisms,
   transparent pricing, geographic coverage, example requests and responses, and documented
   limitations.
4. **Enable frictionless purchasing.** Investigate and implement x402 payments on Hedera. Explore
   a free capability-discovery or quote endpoint that allows agents to evaluate expected data
   availability, coverage, freshness and price before committing to payment.
5. **Establish distribution channels.** Make Hypermaps discoverable through relevant agent
   ecosystems, skill registries, x402 marketplaces, MCP directories and conventional web search.
6. **Benchmark and validate agent preference.** Design and execute controlled experiments in which
   autonomous agents independently choose between Hypermaps and their existing tools to accomplish
   representative spatial information tasks. Measure service discovery rate, tool selection rate,
   paid conversion rate, task completion and accuracy, total execution cost and latency, and
   repeat usage. Publish reproducible benchmarks rather than relying on unsubstantiated marketing
   claims.

### Success criteria

An autonomous agent with an authorized, funded wallet and no prior Hypermaps integration can
independently:

1. Discover Hypermaps.
2. Understand its capabilities and pricing.
3. Determine whether it offers an advantage over existing alternatives.
4. Purchase and retrieve Places data through x402.
5. Successfully complete its original task.

The ultimate validation is that agents voluntarily choose Hypermaps over available alternatives
because it improves their task outcomes or execution economics.

### Execution approach

Review the existing Hypermaps and WorldKit infrastructure before proposing architectural changes.
Identify what can be reused, research existing competitors and standards, and develop a
prioritized implementation plan.

Start with the smallest experiment capable of validating the core hypothesis. Avoid overengineering
before establishing genuine agent demand. Treat proposed endpoints, pricing and distribution
mechanisms as hypotheses rather than fixed requirements.
