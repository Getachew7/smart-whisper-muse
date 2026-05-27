import { createFileRoute } from "@tanstack/react-router";
import { ChatView } from "@/components/ChatView";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Chat — MINDVAULT" },
      { name: "description", content: "Ask your private knowledge base anything. Grounded, cited answers from your local vault." },
      { property: "og:title", content: "Chat — MINDVAULT" },
      { property: "og:description", content: "Grounded answers from your private vault." },
    ],
  }),
  component: () => <ChatView />,
});
