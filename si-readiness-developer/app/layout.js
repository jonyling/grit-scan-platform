export const metadata = {
  title: "SI-Readiness Developer",
  description: "A fictional SI-readiness floor for framing, reasoning, and draft audit.",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body style={{ margin: 0 }}>{children}</body>
    </html>
  );
}
