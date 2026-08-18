/**
 * Inject an admin-provided tracking snippet into <head>.
 *
 * Tracking snippets commonly contain <script> tags. Setting innerHTML on a
 * newly-created script does not execute nested script tags, so we parse the
 * snippet and recreate script elements explicitly. The marker lets us replace
 * a snippet during SPA navigation without duplicating it.
 */
export const injectTrackingCode = (marker: string, code?: string | null) => {
  const selector = `[data-flavor-tracking-code="${CSS.escape(marker)}"]`;
  document.head.querySelectorAll(selector).forEach((node) => node.remove());

  const source = code?.trim();
  if (!source) return () => undefined;

  const template = document.createElement('template');
  template.innerHTML = source;
  const nodes = Array.from(template.content.childNodes);

  nodes.forEach((node) => {
    if (node.nodeType === Node.TEXT_NODE && !node.textContent?.trim()) return;

    const next = node.nodeName.toLowerCase() === 'script'
      ? document.createElement('script')
      : node.cloneNode(true) as HTMLElement;

    if (node.nodeName.toLowerCase() === 'script') {
      const sourceScript = node as HTMLScriptElement;
      const script = next as HTMLScriptElement;
      Array.from(sourceScript.attributes).forEach((attr) => script.setAttribute(attr.name, attr.value));
      script.textContent = sourceScript.textContent || '';
    }

    if (next instanceof Element) {
      next.setAttribute('data-flavor-tracking-code', marker);
    }
    document.head.appendChild(next);
  });

  return () => {
    document.head.querySelectorAll(selector).forEach((node) => node.remove());
  };
};