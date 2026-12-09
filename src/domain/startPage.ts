export function selectStartPage(
  hasTimeHistory: boolean,
  hasOwnActiveTeam: boolean,
): 'home' | 'teams' {
  return !hasTimeHistory && hasOwnActiveTeam ? 'teams' : 'home';
}
