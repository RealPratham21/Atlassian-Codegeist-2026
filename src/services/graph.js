const USER_TEAMS = `query PrivateMatch_UserTeams($userId: ID!) {
  atlassianUserInTeams(userId: $userId, first: 25) {
    edges { node { ... on AtlassianTeam { id displayName } } }
    pageInfo { hasNextPage endCursor }
  }
}`;
const TEAM_MEMBERS = `query PrivateMatch_TeamMembers($teamAri: ID!) {
  atlassianTeamMembers(teamAri: $teamAri, first: 25) {
    edges { node { ... on AtlassianUser { id } } }
    pageInfo { hasNextPage endCursor }
  }
}`;
const USER_ISSUES = `query PrivateMatch_UserIssues($userId: ID!) {
  atlassianUserAssignedJiraWorkItems(userId: $userId, first: 25) {
    edges { node { ... on JiraWorkItem { id } } }
    pageInfo { hasNextPage endCursor }
  }
}`;
const ISSUE_GOALS = `query PrivateMatch_IssueGoals($issueId: ID!) {
  jiraWorkItemGoals(id: $issueId, first: 25) {
    edges { node { ... on AtlassianGoal { id } } }
    pageInfo { hasNextPage endCursor }
  }
}`;
const SPACE_TEAMS = `query PrivateMatch_SpaceTeams($spaceAri: ID!) {
  atlassianTeamsBySpace(spaceAri: $spaceAri, first: 25) {
    edges { node { ... on AtlassianTeam { id displayName } } }
    pageInfo { hasNextPage endCursor }
  }
}`;

export function createGraphService({ api }) {
  async function query(document, variables = {}) {
    const response = await api.asUser().requestTeamworkGraph(document, variables);
    if (!response.ok) throw new Error(`Teamwork Graph failed (HTTP ${response.status}).`);
    const result = await response.json();
    if (result.errors?.length) throw new Error(`Teamwork Graph: ${result.errors.map((item) => item.message).join('; ')}`);
    return result.data;
  }
  async function connectivity() {
    const data = await query('query PrivateMatch_Connectivity { echo(myString: "Private Match") }');
    return { echo: data?.echo, connected: data?.echo === 'Private Match' };
  }
  async function userTeams(accountId) {
    const userId = `ari:cloud:identity::user/${accountId}`;
    const data = await query(USER_TEAMS, { userId });
    return { userId, relationship: data?.atlassianUserInTeams };
  }
  async function teamMembers(accountId) {
    // Discover a real team from the signed-in user's graph relationships.
    const teams = await userTeams(accountId);
    const team = teams.relationship?.edges?.map((edge) => edge.node).find(Boolean);
    if (!team) return { team: null, relationship: null, note: 'No accessible team found for this user.' };
    const data = await query(TEAM_MEMBERS, { teamAri: team.id });
    return { team, relationship: data?.atlassianTeamMembers };
  }
  async function userIssues(accountId) {
    const userId = `ari:cloud:identity::user/${accountId}`;
    const data = await query(USER_ISSUES, { userId });
    return { userId, relationship: data?.atlassianUserAssignedJiraWorkItems };
  }
  async function issueGoals(cloudId, issueId) {
    const issueAri = `ari:cloud:jira:${cloudId}:issue/${issueId}`;
    const data = await query(ISSUE_GOALS, { issueId: issueAri });
    return { issueAri, relationship: data?.jiraWorkItemGoals,
      note: 'Goals are a supported related-content traversal. Jira-to-Confluence-page needs a persisted query.' };
  }
  async function teamsBySpace(cloudId, projectId) {
    // Jira projects/spaces use the project ARI form in Teamwork Graph.
    const spaceAri = `ari:cloud:jira:${cloudId}:project/${projectId}`;
    const data = await query(SPACE_TEAMS, { spaceAri });
    return { spaceAri, relationship: data?.atlassianTeamsBySpace };
  }
  return { connectivity, userTeams, teamMembers, userIssues, issueGoals, teamsBySpace };
}
