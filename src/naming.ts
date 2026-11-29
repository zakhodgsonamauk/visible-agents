export function slug(text: string, maxWords = 4): string {
  const words = text.toLowerCase().replace(/[^a-z0-9]+/g, '-').split('-').filter((word) => word !== '');
  const joined = words.slice(0, maxWords).join('-').slice(0, 40).replace(/-+$/, '');
  return joined === '' ? 'helper' : joined;
}

/** The helper's session name and tab title, e.g. review-the-login-page-3f2a9c. */
export function helperId(description: string, random: () => string): string {
  return `${slug(description)}-${random()}`;
}

/** One Windows Terminal window per top-level session; nested helpers reuse it. */
export function windowName(rootSessionId: string): string {
  return `va-${slug(rootSessionId, 1).slice(0, 8)}`;
}
