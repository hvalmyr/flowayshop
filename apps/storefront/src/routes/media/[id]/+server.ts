import {derivative} from '../../../lib/server/store';
import type {RequestHandler} from './$types';
export const GET:RequestHandler=({params})=>derivative(params.id);
