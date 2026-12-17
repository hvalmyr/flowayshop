import {siteConfig} from '../lib/server/seo';
import type {LayoutServerLoad} from './$types';
export const load:LayoutServerLoad=()=>siteConfig();
