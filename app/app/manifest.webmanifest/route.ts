import { appManifest } from '@/lib/app-manifest';

export const dynamic = 'force-dynamic';
export async function GET() { return appManifest('customer'); }
