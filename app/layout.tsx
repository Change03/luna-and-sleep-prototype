import type { Metadata } from "next";
export const metadata: Metadata = { title: "루나앤슬립 공식 브랜드몰", description: "침실부터 거실까지, 루나앤슬립의 편안한 일상." };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="ko"><body>{children}</body></html>; }
