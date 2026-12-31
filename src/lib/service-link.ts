/**
 * Links that open one service's details: `?service=<name>` on the explorer's
 * own address. The name follows the registry's rule for service names
 * (services/<name>/service.yaml), so anything else in the parameter is ignored.
 */
export const SERVICE_PARAM = 'service';
const SERVICE_NAME = /^[a-z0-9][a-z0-9-]{1,63}$/;

/** The service a link asks for, or null when the address names none or an invalid one. */
export function linkedServiceName(search: string): string | null {
  const name = new URLSearchParams(search).get(SERVICE_PARAM);
  return name !== null && SERVICE_NAME.test(name) ? name : null;
}

/** `href` with the service parameter set to `name`, or removed for null. Other parameters and the hash stay. */
export function withLinkedService(href: string, name: string | null): string {
  const url = new URL(href);
  if (name === null) url.searchParams.delete(SERVICE_PARAM);
  else url.searchParams.set(SERVICE_PARAM, name);
  return url.toString();
}
