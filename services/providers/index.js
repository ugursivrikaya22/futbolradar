const sportsDbDailyProvider = require('./sportsDbDailyProvider');
const { externalSourceEnabled } = require('../externalSources');
const footballProvider = require("./footballProvider");
const apiFootballProvider = require("./apiFootballProvider");
const mockProvider = require("./mockProvider");
const { hasProviderConfig } = require("../../api/_utils");
const LIVE_PROVIDER_RESOURCES = new Set(["matches", "standings", "super-lig-fixtures"]);

function hasLiveProviderConfig() {
  return hasProviderConfig();
}

function normalizeProviderName(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/_/g, "-");
}

function providerCandidates(resource) {
  const primary = process.env.FOOTBALL_PRIMARY_PROVIDER;
  const matchProvider = process.env.FOOTBALL_MATCH_PROVIDER;
  const playerProvider = process.env.FOOTBALL_PLAYER_PROVIDER;
  const transferProvider = process.env.FOOTBALL_TRANSFER_PROVIDER;

  if (resource === "matches" || resource === "standings") {
    // API-Football covers the multi-league live-score surface. Explicit env
    // choices still win; this default only prevents a configured API-Football
    // key from being ignored when routing variables are missing.
    return [matchProvider, primary, "api-football", "football-data", ...(resource === "matches" ? ["thesportsdb-daily"] : []), "mock"];
  }

  if (resource === "match-detail") {
    return [matchProvider, primary, "api-football", "mock"];
  }

  if (resource === "super-lig-fixtures") {
    return [matchProvider, primary, "api-football", "football-data", "mock"];
  }

  if (resource === "players") {
    return [playerProvider, primary, "mock"];
  }

  if (resource === "transfers") {
    return [transferProvider, playerProvider, primary, "mock"];
  }

  if (resource === "teams" || resource === "squad") {
    return [process.env.FOOTBALL_TEAM_PROVIDER, primary, "mock"];
  }

  if (resource === "momentum" || resource === "signals" || resource === "analyses") {
    return ["mock"];
  }

  return [primary, "mock"];
}

function supportsFootballData(resource) {
  return !resource || LIVE_PROVIDER_RESOURCES.has(resource);
}

function resolveProviderByName(name, resource) {
  const normalized = normalizeProviderName(name);

  if (["api-football", "apifootball", "api-sports", "apisports"].includes(normalized)) {
    return apiFootballProvider.hasConfig() ? apiFootballProvider : null;
  }

  if (["football-data", "football-data.org", "football"].includes(normalized)) {
    return externalSourceEnabled("footballData") && hasLiveProviderConfig() && supportsFootballData(resource) ? footballProvider : null;
  }

  if (normalized === "thesportsdb-daily" && resource === "matches") {
    return externalSourceEnabled("theSportsDb") ? sportsDbDailyProvider : null;
  }

  if (normalized === "mock") {
    return mockProvider;
  }

  return null;
}

function getProvider(resource) {
  return getProviderChain(resource)[0];
}

/**
 * Every provider that could answer for this resource, in preference order,
 * always ending with the curated mock provider.
 *
 * Single-provider selection was the production failure mode: API-Football's
 * free plan rejects the current season, so `/api/matches` returned
 * `ok:false` with an empty array and the match pages rendered an empty
 * state — even though a second live provider and curated data were
 * available. Callers walk this chain and only give up once every provider
 * has actually been tried.
 */
function getProviderChain(resource) {
  const chain = [];

  for (const candidate of providerCandidates(resource)) {
    const provider = resolveProviderByName(candidate, resource);
    if (provider && !chain.includes(provider)) {
      chain.push(provider);
    }
  }

  if (!chain.includes(mockProvider)) {
    chain.push(mockProvider);
  }

  return chain;
}

module.exports = {
  getProvider,
  getProviderChain,
  hasLiveProviderConfig,
  LIVE_PROVIDER_RESOURCES,
  mockProvider,
  footballProvider,
  apiFootballProvider,
  normalizeProviderName,
  providerCandidates
};
