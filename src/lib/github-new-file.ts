/**
 * Longest github.com "new file" link that still opens the editor, with room
 * to spare. Measured on github.com/gokite-ai/kite-x402-services/new/main in
 * December 2026: GitHub answers a link longer than about 8,200 characters
 * with 414 URI Too Long, and a signed-out visitor, whom GitHub redirects to
 * sign in with the whole link escaped again, gets a 500 from about 6,900
 * characters of URL-encoded YAML.
 */
export const GITHUB_URL_LIMIT = 6000;

export interface RegistryNewFileLink {
  url: string;
  /** False when the manifest is too long to travel in the link: the editor opens empty. */
  prefilled: boolean;
}

/**
 * Link to GitHub's "new file" editor for services/<name>/service.yaml in the
 * official registry, with the YAML pre-filled when it fits in a URL. A longer
 * manifest gets the link without it, so the button still opens the editor
 * instead of a 414 error page.
 */
export function registryNewFileLink(name: string, yamlContent: string): RegistryNewFileLink {
  const base = `https://github.com/gokite-ai/kite-x402-services/new/main?filename=services/${encodeURIComponent(name)}/service.yaml`;
  const url = `${base}&value=${encodeURIComponent(yamlContent)}`;
  return url.length <= GITHUB_URL_LIMIT ? { url, prefilled: true } : { url: base, prefilled: false };
}
