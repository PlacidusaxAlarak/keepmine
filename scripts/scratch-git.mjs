import { dirname, join } from 'node:path'

// Keep disposable checks independent of the invoking repository. In
// particular, hooks can pass down a worktree and a real index in GIT_*.
export function scratchGitEnv(base) {
  const env = {...process.env}
  for (const key of Object.keys(env)) if (/^GIT_/i.test(key)) delete env[key]
  return {
    ...env, LC_ALL: 'C', GIT_CONFIG_NOSYSTEM: '1', GIT_ATTR_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: join(base, 'no-gitconfig'), GIT_CEILING_DIRECTORIES: dirname(base),
    GIT_CONFIG_COUNT: '2', GIT_CONFIG_KEY_0: 'core.attributesFile',
    GIT_CONFIG_VALUE_0: join(base, 'no-attributes'), GIT_CONFIG_KEY_1: 'core.excludesFile',
    GIT_CONFIG_VALUE_1: join(base, 'no-excludes')
  }
}
