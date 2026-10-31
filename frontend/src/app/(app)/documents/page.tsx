import { FolderOpen } from "lucide-react";
import { DocumentLibrary } from "@/components/documents/library";
import { Page } from "@/components/shared/page";

export const metadata = { title: "Documents" };
export default function Page_() {
  return (
    <Page icon={FolderOpen} title="Documents" description="Upload, organise and analyse your documents. Every tool works on this library.">
      <DocumentLibrary full />
    </Page>
  );
}
