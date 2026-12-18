import { crawl } from '@/src/catalog';
import { vendors } from '@/src/vendors';

Promise.all(vendors.filter((v) => v.dom).map(crawl)).finally(() => browser.runtime.sendMessage({ type: 'crawled', done: true }));
