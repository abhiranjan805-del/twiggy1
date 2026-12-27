import "./globals.css";

export const metadata = {
  title: "Twiggy — Fast Food Delivery",
  description: "Restaurants, live dishes, cart, COD checkout & step-by-step tracking.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 text-slate-950 antialiased">
        {children}
      </body>
    </html>
  );
}
