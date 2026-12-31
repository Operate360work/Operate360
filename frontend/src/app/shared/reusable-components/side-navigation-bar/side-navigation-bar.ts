
import {
  Component,
  computed,
  input,
  linkedSignal,
  output,
  signal
} from '@angular/core';

import { NgTemplateOutlet } from '@angular/common';


// ==========================================
// SIDEBAR CONFIGURATION INTERFACES
// ==========================================

export interface NavigationItem {
  id: string;
  label: string;
  icon: string;
  route?: string;
  disabled?: boolean;
  children?: NavigationItem[];
}

export interface SidebarProfile {
  name: string;
  role: string;
  initials: string;
}


// ==========================================
// SIDEBAR COMPONENT
// ==========================================

@Component({
  selector: 'app-side-navigation-bar',
  standalone: true,
  imports: [NgTemplateOutlet],
  templateUrl: './side-navigation-bar.html',
  host: { class: 'flex shrink-0 h-full' }
})
export class SideNavigationBar {

  // ========================================
  // INPUTS
  // ========================================

  readonly brandName = input('Operate360');

  readonly brandSubtitle = input('');

  readonly sectionTitle = input('Navigation');

  readonly menuItems = input<NavigationItem[]>([]);

  readonly activeItem = input('');

  readonly collapsed = input(false);

  readonly mobileOpen = input(false);

  readonly profile = input<SidebarProfile | null>(null);

  readonly showLogout = input(true);


  // ========================================
  // OUTPUTS
  // ========================================

  readonly menuSelected = output<NavigationItem>();

  readonly logoutClicked = output<void>();

  readonly mobileClosed = output<void>();


  // ========================================
  // ACTIVE MENU ANCESTORS
  // ========================================

  readonly activeAncestors = computed(() => {

    return this.findAncestorIds(
      this.menuItems(),
      this.activeItem()
    ) ?? [];

  });


  // ========================================
  // EXPANDED MENU STATE
  // ========================================

  readonly expandedItems = linkedSignal<string[], string[]>({

    source: this.activeAncestors,

    computation: (ancestors, previous) => {

      return [
        ...new Set([
          ...(previous?.value ?? []),
          ...ancestors
        ])
      ];

    }

  });


  // ========================================
  // COLLAPSED SIDEBAR FLYOUT STATE
  // ========================================

  readonly flyoutItem = linkedSignal<
    boolean,
    NavigationItem | null
  >({

    source: this.collapsed,

    computation: () => null

  });


  readonly flyoutTop = signal(80);


  // ========================================
  // CHECK WHETHER ITEM HAS CHILDREN
  // ========================================

  hasChildren(item: NavigationItem): boolean {

    return !!item.children?.length;

  }


  // ========================================
  // CHECK WHETHER ITEM IS EXPANDED
  // ========================================

  isExpanded(itemId: string): boolean {

    return this.expandedItems().includes(itemId);

  }


  // ========================================
  // CHECK ACTIVE MENU ITEM
  // ========================================

  isActive(itemId: string): boolean {

    return this.activeItem() === itemId;

  }


  // ========================================
  // CHECK ACTIVE ANCESTOR
  // ========================================

  isActiveAncestor(itemId: string): boolean {

    return this.activeAncestors().includes(itemId);

  }


  // ========================================
  // FIND ACTIVE MENU ANCESTORS RECURSIVELY
  // ========================================

  private findAncestorIds(
    items: NavigationItem[],
    targetId: string
  ): string[] | null {

    if (!targetId) {
      return null;
    }

    for (const item of items) {

      if (item.id === targetId) {

        return [];

      }

      if (item.children?.length) {

        const childPath = this.findAncestorIds(
          item.children,
          targetId
        );

        if (childPath !== null) {

          return [item.id, ...childPath];

        }

      }

    }

    return null;

  }


  // ========================================
  // EXPAND / COLLAPSE MENU GROUP
  // ========================================

  toggleExpanded(itemId: string): void {

    this.expandedItems.update(items => {

      if (items.includes(itemId)) {

        return items.filter(id => id !== itemId);

      }

      return [...items, itemId];

    });

  }


  // ========================================
  // HANDLE MENU SELECTION
  // ========================================

  selectMenu(
    item: NavigationItem,
    event: MouseEvent,
    depth: number,
    inFlyout = false
  ): void {

    if (item.disabled) {
      return;
    }


    // Parent menu item
    if (this.hasChildren(item)) {

      const desktopCollapsed =
        this.collapsed() &&
        window.matchMedia('(min-width: 1024px)').matches;


      // Open flyout for collapsed desktop sidebar
      if (
        desktopCollapsed &&
        depth === 0 &&
        !inFlyout
      ) {

        this.toggleFlyout(item, event);

        return;

      }


      // Expand / collapse regular nested menu
      this.toggleExpanded(item.id);

      return;

    }


    // Leaf menu item
    this.menuSelected.emit(item);

    this.closeFlyout();

    this.closeMobile();

  }


  // ========================================
  // COLLAPSED SIDEBAR FLYOUT
  // ========================================

  toggleFlyout(
    item: NavigationItem,
    event: MouseEvent
  ): void {

    if (this.flyoutItem()?.id === item.id) {

      this.closeFlyout();

      return;

    }

    const element = event.currentTarget as HTMLElement;

    const bounds = element.getBoundingClientRect();

    const maximumTop = Math.max(
      16,
      window.innerHeight - 280
    );

    this.flyoutTop.set(
      Math.max(16, Math.min(bounds.top, maximumTop))
    );

    this.flyoutItem.set(item);

  }


  closeFlyout(): void {

    this.flyoutItem.set(null);

  }


  // ========================================
  // LOGOUT
  // ========================================

  logout(): void {

    this.closeFlyout();

    this.closeMobile();

    this.logoutClicked.emit();

  }


  // ========================================
  // CLOSE MOBILE SIDEBAR
  // ========================================

  closeMobile(): void {

    this.mobileClosed.emit();

  }

}
