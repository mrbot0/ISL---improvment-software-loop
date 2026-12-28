/**
 * What a page has to know of each service. `ownSite`: it has an address of its own, always. `reports`: people write
 * there what does not work. `errors`: it counts what goes wrong in the running application. `requests`: it holds the
 * pull requests, and the repository can be made, copied or sent there. `changes`: the company approves there what goes out. `pages`: the company writes there about its software. `waits`: anybody can put the label, so a person reads first.
 */
export const TRACKERS = {
  github: {
    name: 'GitHub', site: 'https://github.com', reports: true, requests: true, place: ['Project', 'As in owner/name.'],
    token: 'GitHub, Settings, Developer settings, Fine-grained tokens: only this project, with Issues in writing. For the pull request also Pull requests, and Contents to send the branch.',
  },
  gitlab: {
    name: 'GitLab', site: 'https://gitlab.com', reports: true, requests: true, place: ['Project', 'As in group/name.'],
    token: 'GitLab, the settings of the project, Access tokens: role Developer, permission api. To send the branch also write_repository.',
  },
  azure: {
    name: 'Azure DevOps', site: 'https://dev.azure.com', reports: true, requests: true, waits: true, place: ['Project', 'As in organisation/project. Add /repository when it has another name.'],
    token: 'Azure DevOps, User settings, Personal access tokens: Work Items in reading and writing. For the pull request also Code, in reading and writing.',
  },
  bitbucket: {
    name: 'Bitbucket', site: 'https://bitbucket.org', requests: true, person: 'Email of who made the token (only for a personal one)', place: ['Repository', 'As in workspace/repository.'],
    token: 'Bitbucket, the settings of the repository, Access tokens: Repositories and Pull requests, both in writing.',
  },
  bitbucketServer: {
    name: 'Bitbucket Data Center', site: 'https://bitbucket.…', ownSite: true, requests: true, place: ['Repository', 'The key of its project and its name, as in SHOP/web.'],
    token: 'Bitbucket, the settings of the repository, HTTP access tokens: Repository write.',
  },
  jira: {
    name: 'Jira', site: 'https://….atlassian.net', ownSite: true, reports: true, waits: true, person: 'Email of who made the token', place: ['Key of the project', 'The letters before the number, as in SHOP.'],
    token: 'In the cloud: id.atlassian.com, Security, API tokens. On a server of yours: a personal access token, and no email.',
  },
  sentry: {
    name: 'Sentry', site: 'https://sentry.io', errors: true, waits: true, place: ['Project', 'As in organisation/project.'],
    token: 'Sentry, Settings, Custom integrations: an internal one, with Issue & Event in writing and Project in reading.',
  },
  datadog: {
    name: 'Datadog', site: 'https://app.datadoghq.com', errors: true, waits: true, place: ['Service', 'Its name, as Datadog knows it.'],
    token: 'Datadog, a token of a service account that may read and write Error Tracking. Or the API key and the application key, with a space between them.',
  },
  serviceNow: {
    name: 'ServiceNow', site: 'https://….service-now.com', ownSite: true, changes: true, waits: true, person: 'User (empty for an API key)', place: ['Group', 'The group the change requests are for, as it is written there.'],
    token: 'The password of an account made for this, or a key of the REST API. It must read and write change requests, and read groups.',
  },
  confluence: {
    name: 'Confluence', site: 'https://….atlassian.net', ownSite: true, pages: true, person: 'Email of who made the token', place: ['Key of the space', 'The letters in its address, as in SHOP. Only Confluence in the cloud.'],
    token: 'id.atlassian.com, Security, API tokens. Better of an account that can read only what everybody here may know.',
  },
  notion: {
    name: 'Notion', site: 'https://api.notion.com', pages: true, place: null,
    token: 'notion.so/my-integrations: an internal one, that can only read. Then share with it the pages the agents have to know.',
  },
  sharepoint: {
    name: 'SharePoint', site: 'https://graph.microsoft.com', pages: true, person: 'Tenant and identifier of the application, with a / between them', place: ['Site', 'As in its address: contoso.sharepoint.com/sites/Shop.'],
    token: 'Entra ID, App registrations: the secret of an application with the permission Sites.Selected in reading for this site, or Sites.Read.All for all of them.',
  },
};
