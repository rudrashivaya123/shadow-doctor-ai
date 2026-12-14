import { LayoutDashboard, Stethoscope, Users, History, CreditCard, Zap, Brain, BookOpenCheck, ScanLine } from "lucide-react";
import { useEffect, useState } from "react";
import { NavLink } from "@/components/NavLink";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";

const items = [
  { title: "Dashboard", url: "/dashboard", icon: LayoutDashboard },
  { title: "New Consultation", url: "/dashboard/consultation", icon: Stethoscope },
  { title: "EviSmart", url: "/dashboard/evismart", icon: Zap },
  { title: "OPD Copilot", url: "/dashboard/copilot", icon: Brain },
  { title: "Radiology Reports", url: "/dashboard/radiology-reports", icon: ScanLine },
  { title: "Patients", url: "/dashboard/patients", icon: Users },
  { title: "History", url: "/dashboard/history", icon: History },
  { title: "Subscription", url: "/dashboard/subscription", icon: CreditCard },
];

export function AppSidebar() {
  const { state } = useSidebar();
  const collapsed = state === "collapsed";
  const { user } = useAuth();
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => {
    let active = true;
    setIsAdmin(false);
    if (user?.id) {
      void Promise.resolve(supabase.rpc("has_role", { _user_id: user.id, _role: "admin" }))
        .then(({ data, error }) => {
          if (active && !error) setIsAdmin(data === true);
        })
        .catch(() => {
          if (active) setIsAdmin(false);
        });
    }
    return () => { active = false; };
  }, [user?.id]);

  const visibleItems = isAdmin
    ? [...items, { title: "Knowledge Centre", url: "/dashboard/admin/knowledge-centre", icon: BookOpenCheck }]
    : items;

  return (
    <Sidebar collapsible="icon">
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Menu</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {visibleItems.map((item) => (
                <SidebarMenuItem key={item.title}>
                  <SidebarMenuButton asChild>
                    <NavLink
                      to={item.url}
                      end={item.url === "/dashboard"}
                      className="hover:bg-muted/50"
                      activeClassName="bg-sidebar-accent text-sidebar-primary font-medium"
                    >
                      <item.icon className="mr-2 h-4 w-4" />
                      {!collapsed && <span>{item.title}</span>}
                    </NavLink>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
    </Sidebar>
  );
}
