import type { ReactNode } from 'react';
import { LogoTorres } from '@/components/shared/LogoTorres';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export interface AuthLayoutProps {
  titulo: string;
  descricao: string;
  children: ReactNode;
}

/** Card centralizado das telas fora do layout: login, esqueci e redefinir a senha. */
export function AuthLayout({ titulo, descricao, children }: Readonly<AuthLayoutProps>) {
  return (
    <main className="flex min-h-svh items-center justify-center bg-muted/40 p-4">
      <Card className="w-full max-w-sm">
        <CardHeader className="items-center text-center">
          <LogoTorres className="mx-auto mb-4 h-16 w-auto" />
          <CardTitle className="text-xl">{titulo}</CardTitle>
          <CardDescription>{descricao}</CardDescription>
        </CardHeader>
        <CardContent>{children}</CardContent>
      </Card>
    </main>
  );
}
