/**
 * @fileoverview Rewrites the spellings that every later rule would misread. Both fields of the caller
 * go through it once, before anything else looks at them.
 * @module services/resolver/tidy-text
 */

import { joinText } from './normalize.js';
import { readOsRelease } from './os-release.js';

/** An archive name of Kafka begins with the version of Scala: `kafka_2.13-3.6.0`. */
const KAFKA_ARCHIVE = /\bkafka_2\.\d+(?:\.\d+)?-(?=\d)/i;

/**
 * Pairs of markers where a CLI prints its own version before the server's. Each pair drops the
 * client half only when its matching server marker follows, in one linear pass per pair.
 */
const CLIENT_SERVER_PAIRS: readonly (readonly [client: RegExp, server: RegExp])[] = [
  // `kubectl`, `cmctl`, `oc`, `istioctl`, `calicoctl` (text, YAML, and compact JSON).
  [/\bclient ?version"?:/i, /\b(?:server ?version|control plane version|cluster version)"?:/i],
  // `dapr --version`.
  [/\bcli version:/i, /\bruntime version:/i],
  // `argocd version` and `argo version`.
  [/(?<![\w-])argocd:/i, /(?<![\w-])argocd-server:/i],
  [/(?<![\w-])argo:/i, /(?<![\w-])argo-server:/i],
  // `mongo` shell.
  [/\bmongodb shell version\b/i, /\bmongodb server version:/i],
  // `mysql` and `mariadb` status (`\s`).
  [/\b(?:mysql|mariadb) (?:ver|from)\b/i, /\bserver version:/i],
  // `cilium version` — only `(running)` is an installed version.
  [
    /(?<![\w-])(?:cilium-cli:|cilium image \((?:default|stable)\):)/i,
    /(?<![\w-])cilium image \(running\):/i,
  ],
];

/** `cilium image (default)` and `(stable)` name upstream targets, never an installed release. */
const CILIUM_NON_RUNNING = /\bcilium image \((?:default|stable)\): ?\S+/gi;

const CLIENT_SECTION = /(?<![\w-])client:/i;
const SERVER_SECTION = /(?<![\w-])server:/i;
const DOCKER_ENGINE = /(?<![\w-])engine:/i;
const DOCKER_COMPONENT = /(?<![\w-])(?:containerd|runc):/i;
const DOCKER_SERVER_VERSION = /(?<![\w-])server version:/i;
const PSQL_OPEN = /\bpsql \(/i;

/**
 * `2k8`, `w2k8`, `win2k12r2`, `SQL 2k19`: a year from 2000 on. A name has to be joined to it or nothing at
 * all, since the letters of a hash can read the same.
 */
const SHORT_YEAR =
  /(?<![\w.-])(?:(?<name>w|win(?:dows)?|server|(?:ms)?sql|office|exchange)-?)?2k(?<year>\d{0,2})(?=r\d|sp\d|[^\w-]|$)/gi;

/**
 * Longest text the rules read, once folded: the longest version text a tool takes, in Korean, whose
 * syllables fold to three letters each. A few characters fold to many more, as `U+FDFA` does to 18.
 */
const MAX_FOLDED_LENGTH = 3000;

/** Collapses whitespace and spells out what is written in a form of its own. */
export function tidy(text: string): string {
  return cutFolded(spellOut(text));
}

function spellOut(text: string): string {
  const normalized = readOsRelease(text.replace(/\s+/g, ' ').trim()).replace(
    KAFKA_ARCHIVE,
    'kafka ',
  );
  return stripClientVersion(normalized).replace(
    SHORT_YEAR,
    (_, name: string | undefined, year: string) =>
      joinText(name?.replace(/^w$/i, 'windows'), `20${year.padStart(2, '0')}`),
  );
}

/** Drops a client version printed in front of the server, cluster, runtime, or engine version. */
function stripClientVersion(text: string): string {
  let out = text;
  for (const [client, server] of CLIENT_SERVER_PAIRS) {
    out = dropBefore(out, client, server);
  }
  out = stripDockerClient(out);
  out = stripPsqlClient(out);
  if (out.toLowerCase().includes('cilium image (')) {
    out = out.replace(CILIUM_NON_RUNNING, '').replace(/\s+/g, ' ').trim();
  }
  return out;
}

function dropBefore(text: string, client: RegExp, server: RegExp): string {
  const start = client.exec(text);
  if (!start) return text;
  const rest = text.slice(start.index + start[0].length);
  const end = server.exec(rest);
  return end ? text.slice(0, start.index) + rest.slice(end.index) : text;
}

/**
 * `docker version`, `docker info`, and `podman version` print `Client:` before `Server:`. Under
 * `Server:`, Docker Desktop prints its own version ahead of `Engine:`, and `docker info` prints
 * container counts ahead of `Server Version:`.
 */
function stripDockerClient(text: string): string {
  const out = dropBefore(text, CLIENT_SECTION, SERVER_SECTION);
  const server = SERVER_SECTION.exec(out);
  if (!server) return out;
  const afterServer = out.slice(server.index + server[0].length);
  const serverVersion = DOCKER_SERVER_VERSION.exec(afterServer);
  if (serverVersion) return out.slice(0, server.index) + afterServer.slice(serverVersion.index);
  const engine = DOCKER_ENGINE.exec(afterServer);
  const component = DOCKER_COMPONENT.exec(afterServer);
  return engine && (!component || engine.index < component.index)
    ? out.slice(0, server.index) + afterServer.slice(engine.index)
    : out;
}

/** `psql (17.2, server 12.17)` and `psql (16.4 (Ubuntu ...), server 12.17)` print client first. */
function stripPsqlClient(text: string): string {
  const open = PSQL_OPEN.exec(text);
  if (!open) return text;
  const start = open.index + open[0].length;
  let depth = 1;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (ch === '(') {
      depth++;
    } else if (ch === ')') {
      depth--;
      if (depth === 0) return text;
    } else if (
      depth === 1 &&
      ch === ',' &&
      text.slice(i, i + 9).toLowerCase() === ', server ' &&
      isDigit(text.charCodeAt(i + 9))
    ) {
      return text.slice(0, start) + text.slice(i + 2);
    }
  }
  return text;
}

function isDigit(code: number): boolean {
  return code >= 48 && code <= 57;
}

/** Cuts a text where its folded form gets longer than the rules read. */
function cutFolded(text: string): string {
  if (text.normalize('NFKD').length <= MAX_FOLDED_LENGTH) return text;
  let end = 0;
  let foldedLength = 0;
  for (const char of text) {
    foldedLength += char.normalize('NFKD').length;
    if (foldedLength > MAX_FOLDED_LENGTH) break;
    end += char.length;
  }
  return text.slice(0, end).trim();
}
