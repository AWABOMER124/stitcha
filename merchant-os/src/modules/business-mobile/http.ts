import { NextResponse } from 'next/server';
import { AppError } from '@/lib/errors';
import { ZodError } from 'zod';
const headers = { 'Cache-Control': 'no-store', Vary: 'Authorization, X-Wasla-Context' };
export function businessData(data: unknown) { return NextResponse.json({ data }, { headers }); }
export function businessError(error: unknown) { return NextResponse.json({ message: error instanceof ZodError ? 'راجع البيانات المدخلة.' : error instanceof AppError ? error.message : 'تعذر إكمال العملية. حاول مرة أخرى.' }, { status: error instanceof ZodError ? 422 : error instanceof AppError ? error.statusCode : 500, headers }); }
