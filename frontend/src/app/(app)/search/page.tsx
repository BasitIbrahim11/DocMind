import { Suspense } from "react";
import { Search } from "@/components/search/search";

export const metadata = { title: "Search" };
export default function Page() {
  return <Suspense><Search /></Suspense>;
}
