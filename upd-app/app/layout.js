export const metadata = {
  title: "Unique Perspective · Mr. Pan · Bradbury",
  description: "Frame a puzzle; keep evidence separate from explanation.",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body style={{ margin: 0 }}>{children}</body>
    </html>
  );
}
