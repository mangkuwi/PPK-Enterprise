import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
export const Page = ({ children, className }: { children: ReactNode; className?: string }) => <div className={cn('h-full overflow-auto p-3 sm:p-6', className)}>{children}</div>;
