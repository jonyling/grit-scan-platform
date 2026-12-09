export const metadata = {
  title: "Bradbury Growth OS — Working Prototype",
  description: "A fictional four-week pilot for clearer thinking and chosen evidence.",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body style={{ margin: 0 }}>{children}</body>
    </html>
  );
}
