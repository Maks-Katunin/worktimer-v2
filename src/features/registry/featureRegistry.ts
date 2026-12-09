type Feature = {
  phase: 1 | 2 | 3 | 4 | 5;
  state: 'enabled' | 'disabled' | 'planned';
  modules: readonly string[];
  permissions: readonly string[];
  minimumContexts?: number;
  minimumTeams?: number;
};

export const featureRegistry = {
  'context.personal': { phase: 1, state: 'enabled', modules: ['local'], permissions: [] },
  'workEntry.write': { phase: 1, state: 'enabled', modules: ['local'], permissions: [] },
  'journal.personal': { phase: 1, state: 'enabled', modules: ['local'], permissions: [] },
  'statistics.personal': { phase: 1, state: 'enabled', modules: ['local'], permissions: [] },
  'account.signIn': { phase: 2, state: 'enabled', modules: ['auth'], permissions: [] },
  'cloud.sync': {
    phase: 2,
    state: 'planned',
    modules: ['auth', 'cloud'],
    permissions: ['account.active', 'account.emailVerified'],
  },
  'context.selector': {
    phase: 3,
    state: 'planned',
    modules: ['teams'],
    permissions: ['membership.active'],
    minimumContexts: 2,
  },
  'journal.contexts': {
    phase: 3,
    state: 'planned',
    modules: ['teams'],
    permissions: [],
    minimumContexts: 2,
  },
  'statistics.combined': {
    phase: 3,
    state: 'planned',
    modules: ['teams'],
    permissions: [],
    minimumContexts: 2,
  },
  'statistics.teams': {
    phase: 3,
    state: 'planned',
    modules: ['teams'],
    permissions: [],
    minimumTeams: 2,
  },
  'teams.overview': { phase: 1, state: 'enabled', modules: ['local'], permissions: [] },
  'teams.create': {
    phase: 3,
    state: 'planned',
    modules: ['auth', 'teams'],
    permissions: ['account.active'],
  },
  'teams.join': { phase: 3, state: 'planned', modules: ['teams'], permissions: ['account.active'] },
  'teams.members': { phase: 3, state: 'planned', modules: ['teams'], permissions: ['team.manage'] },
  'teams.invitations': {
    phase: 3,
    state: 'planned',
    modules: ['teams'],
    permissions: ['team.invite'],
  },
  'teams.multiUseInvitation': {
    phase: 3,
    state: 'planned',
    modules: ['teams'],
    permissions: ['team.manage'],
  },
  'supervisor.memberAlias': {
    phase: 3,
    state: 'planned',
    modules: ['teams'],
    permissions: ['team.manage'],
  },
  'supervisor.periodLock': {
    phase: 3,
    state: 'planned',
    modules: ['teams'],
    permissions: ['team.lock'],
  },
  'supervisor.entryUnlock': {
    phase: 3,
    state: 'planned',
    modules: ['teams'],
    permissions: ['team.lock'],
  },
  'reports.generate': {
    phase: 4,
    state: 'planned',
    modules: ['reports'],
    permissions: ['reports.generate'],
  },
  'reports.includeNotes': {
    phase: 4,
    state: 'planned',
    modules: ['reports'],
    permissions: ['notes.readShared'],
  },
  'reports.send': {
    phase: 5,
    state: 'disabled',
    modules: ['reports'],
    permissions: ['reports.send'],
  },
  'leadership.statistics': {
    phase: 5,
    state: 'planned',
    modules: ['teams'],
    permissions: ['team.manage'],
  },
  achievements: { phase: 5, state: 'disabled', modules: ['achievements'], permissions: [] },
} satisfies Record<string, Feature>;

export type FeatureId = keyof typeof featureRegistry;
export interface FeatureContext {
  modules: ReadonlySet<string>;
  permissions: ReadonlySet<string>;
  contextCount: number;
  teamCount: number;
}

export const localFeatures: FeatureContext = {
  modules: new Set(['local']),
  permissions: new Set(),
  contextCount: 1,
  teamCount: 0,
};

export function isFeatureAvailable(id: FeatureId, context: FeatureContext) {
  const feature: Feature = featureRegistry[id];
  return (
    feature.state === 'enabled' &&
    feature.modules.every((module) => context.modules.has(module)) &&
    feature.permissions.every((permission) => context.permissions.has(permission)) &&
    context.contextCount >= (feature.minimumContexts ?? 0) &&
    context.teamCount >= (feature.minimumTeams ?? 0)
  );
}
