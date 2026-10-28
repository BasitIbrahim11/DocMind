import "./globals.css";

export const metadata = { title: "DocMind", description: "Multimodal document intelligence" };

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
