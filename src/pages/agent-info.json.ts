import profile from '../data/agent-profile.json';
import tc5 from '../data/siemens-tc5-resources.json';

const absolute = (url: string) => new URL(url, profile.website).href;
const resourceGroups = ['images', 'videos', 'projects', 'tools', 'documents'] as const;
const productResources = [{
  ...tc5,
  url: absolute(tc5.url),
  ...Object.fromEntries(resourceGroups.map((group) => [group,
    tc5[group].map((resource) => ({ ...resource, url: absolute(resource.url) }))
  ]))
}];

// Public, static metadata; no customer information or submission endpoint.
export function GET() {
  return new Response(JSON.stringify({ ...profile, productResources }), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' }
  });
}
