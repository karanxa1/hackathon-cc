import { NavLink, useNavigate, useMatch, useLocation } from "react-router-dom";
import { useEffect } from "react";
import { useChats } from "../hooks/useChats";
import {
  MessageSquare,
  FolderOpen,
  Database,
  PanelLeftClose,
  PanelLeft,
  Hexagon,
  Plus,
  Trash2,
} from "lucide-react";
import { ThemeToggle } from "./ThemeToggle";

interface SidebarProps {
  isOpen: boolean;
  onToggle: () => void;
}

const navItems = [
  { to: "/", icon: MessageSquare, label: "Chat" },
  { to: "/documents", icon: FolderOpen, label: "Documents" },
  { to: "/explorer", icon: Database, label: "Explorer" },
];

export default function Sidebar({ isOpen, onToggle }: SidebarProps) {
  const { chats, fetchChats, createNewChat, removeChat } = useChats();
  const navigate = useNavigate();
  const location = useLocation();
  const match = useMatch("/c/:chatId");
  const currentChatId = match?.params?.chatId;

  // Use the location pathname to determine if we are on the base chat route to allow setting isActive
  const isBaseChat = location.pathname === "/";
  // Check if we are on a chat route, since the active link might not be exact
  const isChatRoute = isBaseChat || location.pathname.startsWith("/c/");

  useEffect(() => {
    fetchChats();
  }, [fetchChats]);

  const handleNewChat = async () => {
    const newChat = await createNewChat();
    if (newChat) {
      navigate(`/c/${newChat.id}`);
    } else {
      navigate("/");
    }
  };

  const handleDeleteChat = async (e: React.MouseEvent, id: string) => {
    e.preventDefault();
    e.stopPropagation();
    const success = await removeChat(id);
    if (success && currentChatId === id) {
      navigate("/");
    }
  };

  return (
    <>
      {/* Backdrop on mobile */}
      {isOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/60 backdrop-blur-sm lg:hidden animate-fade-in"
          onClick={onToggle}
        />
      )}

      <aside
        className={`glass-sidebar fixed left-0 top-0 z-40 flex h-full flex-col transition-all duration-300 ease-out ${
          isOpen ? "w-64" : "w-0 lg:w-16"
        } overflow-hidden`}
      >
        {/* ── Header ──────────────────────────────────────────── */}
        <div className="flex h-16 items-center gap-3 px-4 border-b border-surface-200/50 dark:border-white/[0.06]">
          {isOpen ? (
            <>
              <div className="glass-icon h-9 w-9 flex-shrink-0">
                <Hexagon className="relative h-5 w-5 text-primary-600 dark:text-emerald-400" />
              </div>
              <div className="flex-1 min-w-0">
                <h1 className="text-sm font-bold tracking-tight text-surface-900 dark:text-white">
                  NexusAI
                </h1>
                <span className="text-[10px] font-medium text-surface-400 dark:text-white/30">
                  Document Intelligence
                </span>
              </div>
              <button
                onClick={onToggle}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-surface-400 hover:bg-surface-100 hover:text-surface-600 dark:text-white/30 dark:hover:bg-white/[0.06] dark:hover:text-white/70 transition-all duration-200"
              >
                <PanelLeftClose className="h-4 w-4" />
              </button>
            </>
          ) : (
            <button
              onClick={onToggle}
              className="mx-auto flex h-9 w-9 items-center justify-center rounded-lg text-surface-400 hover:bg-surface-100 hover:text-surface-600 dark:text-white/30 dark:hover:bg-white/[0.06] dark:hover:text-white/70 transition-all duration-200"
            >
              <PanelLeft className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* ── New Chat Button ─────────────────────────────────── */}
        <div
          className={`px-2.5 pt-3 pb-1 border-b border-surface-200/50 dark:border-white/[0.06]`}
        >
          <button
            onClick={handleNewChat}
            className={`flex items-center gap-2.5 w-full rounded-xl transition-all duration-200 font-medium text-[13px]
              bg-primary-600 hover:bg-primary-700 dark:bg-emerald-500 dark:hover:bg-emerald-600
              text-white shadow-sm
              ${isOpen ? "px-3 py-2.5 justify-start" : "px-0 py-2.5 justify-center"}
            `}
            title="New Chat"
          >
            <Plus className="h-4 w-4 flex-shrink-0" />
            {isOpen && <span>New Chat</span>}
          </button>
        </div>

        {/* ── Navigation ──────────────────────────────────────── */}
        <nav className="flex-1 px-2.5 py-4 space-y-1">
          {navItems.map(({ to, icon: Icon, label }) => (
            <NavLink
              key={to}
              to={to}
              className={() =>
                [
                  (to === "/" && isChatRoute) ||
                  (to !== "/" && location.pathname === to)
                    ? "nav-link-active"
                    : "nav-link-inactive",
                  isOpen ? "px-3 justify-start" : "px-0 justify-center",
                ].join(" ")
              }
            >
              {({ isActive }) => (
                <>
                  <div
                    className={`flex h-8 w-8 items-center justify-center rounded-lg transition-all duration-200 flex-shrink-0 ${
                      (to === "/" && isChatRoute) ||
                      (to !== "/" && location.pathname === to)
                        ? "glass-icon"
                        : "text-surface-400 dark:text-white/35"
                    }`}
                  >
                    <Icon
                      className={`h-[18px] w-[18px] ${
                        (to === "/" && isChatRoute) ||
                        (to !== "/" && location.pathname === to)
                          ? "text-primary-600 dark:text-emerald-400"
                          : ""
                      }`}
                    />
                  </div>
                  {isOpen && (
                    <span className="truncate text-[13px]">{label}</span>
                  )}
                </>
              )}
            </NavLink>
          ))}

          {/* ── Recent Chats ──────────────────────────────────────── */}
          {isOpen && (
            <div className="mt-6">
              <div className="mb-2 px-3 flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-surface-400 dark:text-white/30">
                  Recent Chats
                </span>
              </div>
              <div className="space-y-0.5">
                {chats.length === 0 ? (
                  <div className="px-3 py-2 text-xs text-surface-400 dark:text-white/30 italic">
                    No recent chats
                  </div>
                ) : (
                  chats.map((chat) => (
                    <NavLink
                      key={chat.id}
                      to={`/c/${chat.id}`}
                      className={({ isActive }) =>
                        `group flex items-center justify-between rounded-lg px-3 py-2 text-[13px] transition-all duration-200 ${
                          isActive
                            ? "bg-primary-50 text-primary-700 dark:bg-emerald-500/[0.15] dark:text-emerald-400 font-medium"
                            : "text-surface-600 hover:bg-surface-50 dark:text-white/60 dark:hover:bg-white/[0.06]"
                        }`
                      }
                    >
                      <span className="truncate pr-2">{chat.title}</span>
                      <button
                        onClick={(e) => handleDeleteChat(e, chat.id)}
                        className="opacity-0 group-hover:opacity-100 flex-shrink-0 text-surface-400 hover:text-red-500 dark:text-white/30 dark:hover:text-red-400 transition-all"
                        title="Delete chat"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </NavLink>
                  ))
                )}
              </div>
            </div>
          )}
        </nav>

        {/* ── Footer ──────────────────────────────────────────── */}
        <div
          className={`border-t border-surface-200/50 dark:border-white/[0.06] px-3 py-3 ${
            isOpen ? "flex items-center justify-between" : "flex justify-center"
          }`}
        >
          <ThemeToggle />
          {isOpen && (
            <span className="text-[10px] font-medium text-surface-400 dark:text-white/25">
              v1.0
            </span>
          )}
        </div>
      </aside>
    </>
  );
}
