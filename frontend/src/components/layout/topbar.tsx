"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Bell, ChevronDown, LogOut, Menu, Moon, Search, Settings, Sun, User as UserIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Hint } from "@/components/ui/tooltip";
import { ago, initials } from "@/lib/format";
import { visibleEvent } from "@/lib/prefs";
import { useSession } from "@/providers/session-provider";
import { useWorkspace } from "@/providers/workspace-provider";

function Notifications() {
  const { user } = useSession();
  const { dash, prefs } = useWorkspace();
  const key = `docmind.seen.${user!.id}`;
  const [seen, setSeen] = useState(0);
  const events = (dash?.events || []).filter((e) => visibleEvent(e, prefs));
  useEffect(() => { try { setSeen(Number(localStorage.getItem(key)) || 0); } catch { /* ignore */ } }, [key]);
  const unread = events.filter((e) => e.ts > seen).length;
  const markRead = (open: boolean) => {
    if (open && events.length) { const n = events[0].ts; setSeen(n); try { localStorage.setItem(key, String(n)); } catch { /* ignore */ } }
  };
  return (
    <Popover onOpenChange={markRead}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label={`Notifications${unread ? `, ${unread} new` : ""}`}>
          <Bell className="!size-5" />
          {unread > 0 && <span className="absolute -right-0.5 -top-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-destructive px-1 text-[10px] font-bold text-white">{unread > 9 ? "9+" : unread}</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="border-b px-4 py-3 text-sm font-bold">Notifications</div>
        <div className="max-h-80 divide-y overflow-y-auto">
          {events.length === 0 ? <p className="px-4 py-6 text-center text-sm text-muted-foreground">You&apos;re all caught up.</p> : events.slice(0, 8).map((e) => (
            <div key={e.id} className="px-4 py-3"><b className="block text-[13px]">{e.title}</b><small className="block truncate text-xs text-muted-foreground">{e.detail}</small><time className="text-[11px] text-muted-foreground/80">{ago(e.ts)}</time></div>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function Topbar({ onMenu, onSearch }: { onMenu: () => void; onSearch: () => void }) {
  const { user, signOut } = useSession();
  const { busy, prefs, setPrefs } = useWorkspace();
  const router = useRouter();
  const path = usePathname();
  const label = user!.name || user!.email;
  return (
    <header className="sticky top-0 z-20 flex items-center gap-3 border-b bg-card/85 px-4 py-3 backdrop-blur-md md:px-7">
      <Button variant="ghost" size="icon" className="md:hidden" onClick={onMenu} aria-label="Open menu"><Menu className="!size-5" /></Button>
      <button onClick={onSearch} className="flex h-11 w-full max-w-xl items-center gap-3 rounded-xl border bg-background px-4 text-left text-sm text-muted-foreground shadow-sm transition-colors hover:border-primary/50" aria-label="Search documents or ask a question">
        <Search className="h-[18px] w-[18px] shrink-0" /><span className="flex-1 truncate">Search documents, topics, or ask a question…</span>
        <kbd className="hidden rounded-md border bg-card px-1.5 py-0.5 text-[11px] font-semibold sm:block">Ctrl K</kbd>
      </button>
      {/* utilities: processing, theme, notifications, settings, account */}
      <div className="ml-auto flex items-center gap-1" role="toolbar" aria-label="Utilities">
        {busy && <Badge variant="primary" className="mr-1 hidden gap-1.5 sm:inline-flex" role="status"><span className="h-2 w-2 animate-pulse rounded-full bg-primary" />Processing…</Badge>}
        <Hint label={prefs.theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}>
          <Button variant="ghost" size="icon" onClick={() => setPrefs({ theme: prefs.theme === "dark" ? "light" : "dark" })} aria-label="Toggle theme">
            {prefs.theme === "dark" ? <Sun className="!size-5" /> : <Moon className="!size-5" />}
          </Button>
        </Hint>
        <Notifications />
        <Hint label="Settings">
          <Button variant="ghost" size="icon" asChild className={path.startsWith("/settings") ? "bg-accent text-foreground" : undefined}>
            <Link href="/settings" aria-label="Settings" aria-current={path.startsWith("/settings") ? "page" : undefined}><Settings className="!size-5" /></Link>
          </Button>
        </Hint>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button className="ml-1 flex items-center gap-2.5 rounded-xl py-1 pl-1 pr-2 transition-colors hover:bg-accent" aria-label="Account menu">
              <span className="grid h-9 w-9 place-items-center rounded-full bg-gradient-to-br from-primary to-violet-400 text-[13px] font-bold text-white">{initials(user!)}</span>
              <b className="hidden max-w-[140px] truncate text-sm lg:block">{label}</b><ChevronDown className="hidden h-4 w-4 text-muted-foreground lg:block" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            <DropdownMenuLabel className="normal-case tracking-normal"><b className="block truncate text-sm text-foreground">{label}</b><span className="block truncate text-xs font-normal">{user!.email}</span></DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => router.push("/account")}><UserIcon />Account</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => router.push("/settings")}><Settings />Settings</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem destructive onSelect={() => void signOut()}><LogOut />Sign out</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
