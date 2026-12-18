export function local(text, host, others) {
  const base = host.replace(/^www\./, '');
  const escaped = (s) => s.replaceAll('/', '\\/');
  for (const h of [`www.${base}`, base]) for (const scheme of ['https://', 'http://', '//']) text = text.replaceAll(scheme + h, '').replaceAll(escaped(scheme + h), '');
  for (const h of others) for (const scheme of ['https://', 'http://', '//']) text = text.replaceAll(`${scheme}${h}/`, `/_m/${h}/`).replaceAll(escaped(`${scheme}${h}/`), escaped(`/_m/${h}/`));
  return text;
}

export const inject = (html) => html.replace(/<head[^>]*>/i, '$&<script src="/demo/demo.js"></script><script src="/demo/content.js"></script>');
