export type NavigationItem = {
  label: string;
  icon: string;
  href?: string;
  active?: boolean;
  badge?: string;
};

export type NavigationGroup = {
  section: string;
  items: NavigationItem[];
};
