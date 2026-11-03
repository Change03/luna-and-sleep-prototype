import { env } from 'cloudflare:workers';
import { handleRequest } from '../../../server/api.mjs';

export const dynamic = 'force-dynamic';
export const GET = (request: Request) => handleRequest(request, env);
export const POST = (request: Request) => handleRequest(request, env);
export const PUT = (request: Request) => handleRequest(request, env);
export const PATCH = (request: Request) => handleRequest(request, env);
export const DELETE = (request: Request) => handleRequest(request, env);
