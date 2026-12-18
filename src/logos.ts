const LOGOS = import.meta.glob<string>('/assets/logos/*.png', { eager: true, query: '?inline', import: 'default' });

export const vendorLogo = (id: string) => LOGOS[`/assets/logos/${id}.png`];
