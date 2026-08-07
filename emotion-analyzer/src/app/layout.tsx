import type { Metadata } from 'next';
import Navbar from '@/components/Navbar';
import { AuthProvider } from '@/context/AuthContext';
import RouteGuard from '@/components/RouteGuard';
import './globals.css';

export const metadata: Metadata = {
  title: 'Emotion Analysis System',
  description: 'Record or upload a session to begin real-time emotion analysis with AI-powered transcription.',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&display=swap" rel="stylesheet" />
      </head>
      <body>
        <AuthProvider>
          <RouteGuard>
            <Navbar />
            <main>{children}</main>
            <button className="fab" title="Help">?</button>
          </RouteGuard>
        </AuthProvider>
      </body>
    </html>
  );
}
