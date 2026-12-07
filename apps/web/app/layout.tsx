import './globals.css';
import type { ReactNode } from 'react';
export const metadata = { title: 'MediCore | Hospital Management', description: 'Synthetic-data hospital operations demo' };
export default function RootLayout({children}:{children:ReactNode}) {
  return <html lang="en"><body>{children}</body></html>;
}
