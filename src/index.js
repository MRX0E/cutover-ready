/**
 * Forge Function Entrypoint (src/index.js)
 *
 * Exports the unified resolver handler referenced by `manifest.yml` (`index.handler`).
 * All backend resolver definitions live in `src/resolvers/index.js` so that request
 * routing, Jira REST API calls, and Forge Key-Value Store (@forge/kvs) operations
 * remain modular and easy to maintain.
 */
export { handler } from './resolvers';
