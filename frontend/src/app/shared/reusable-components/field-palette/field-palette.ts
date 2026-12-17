
import {
  Component,
  computed,
  input,
  output,
  signal
} from '@angular/core';

import {
  CdkDrag,
  CdkDragHandle,
  CdkDragPreview,
  CdkDropList
} from '@angular/cdk/drag-drop';

import {
  CdkScrollable
} from '@angular/cdk/scrolling';

import {
  FIELD_REGISTRY
} from '../../../core/registry/dynamic-form-field-registry';

import type {
  FieldCategory
} from '../../../core/registry/dynamic-form-field-registry';

import type {
  FieldType,
  LayoutNode
} from '../../../core/models/dynamic-form-schema.model';


/* ==========================================================
   PALETTE CATEGORY
   ========================================================== */

export type PaletteCategory =
  | FieldCategory
  | 'structure';


/* ==========================================================
   PALETTE ITEM TYPES

   These objects are used for both click-to-add and
   drag-and-drop operations.
   ========================================================== */

interface PaletteItemBase {

  source: 'palette';

  id: string;

  label: string;

  category: PaletteCategory;

  icon: string;

}


export type PaletteFieldItem = PaletteItemBase & {

  kind: 'field';

  type: FieldType;

};


export type PaletteGroupItem = PaletteItemBase & {

  kind: 'group';

  type: 'group';

};


export type PaletteLayoutItem = PaletteItemBase & {

  kind: 'layout';

  type: LayoutNode['type'];

};


export type PaletteItem =

  | PaletteFieldItem

  | PaletteGroupItem

  | PaletteLayoutItem;


/* ==========================================================
   PALETTE SECTION
   ========================================================== */

export interface PaletteSection {

  key: PaletteCategory;

  label: string;

  items: PaletteItem[];

}


/* ==========================================================
   FIELD ICONS

   SVG paths keep the component independent of external
   icon libraries.
   ========================================================== */

const FIELD_ICONS: Record<FieldType, string> = {

  text:
    'M4 6h16M12 6v12M8 18h8',

  textarea:
    'M4 5h16M4 10h16M4 15h16M4 20h10',

  email:
    'M3 5h18v14H3zM3 6l9 7 9-7',

  phone:
    'M7 3H4v4c0 7 6 13 13 13h3v-4l-5-2-2 2a12 12 0 0 1-5-5l2-2z',

  url:
    'M10 13a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-2 2M14 11a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l2-2',

  number:
    'M5 9h14M4 15h14M10 3L7 21M17 3l-3 18',

  currency:
    'M6 4h12M6 9h12M8 4c9 0 9 10 0 10h-2l10 7',

  percentage:
    'M5 19 19 5M9 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0M19 17a2 2 0 1 1-4 0 2 2 0 0 1 4 0',

  date:
    'M3 5h18v16H3zM7 3v4M17 3v4M3 10h18',

  time:
    'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v5l3 2',

  datetime:
    'M3 5h18v16H3zM7 3v4M17 3v4M3 10h18M12 13v4l3 1',

  dateRange:
    'M3 5h18v16H3zM7 3v4M17 3v4M3 10h18M7 15h10M7 18h5',

  select:
    'M3 5h18v14H3zM8 12h3m3-2 3 3 3-3',

  multiSelect:
    'M3 5h18v14H3zM7 9l1 1 2-2M12 9h5M7 15l1 1 2-2M12 15h5',

  radio:
    'M10 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0M13 7h7M10 17a3 3 0 1 1-6 0 3 3 0 0 1 6 0M13 17h7',

  checkbox:
    'M4 4h16v16H4zM8 12l3 3 5-6',

  toggle:
    'M7 7h10a5 5 0 0 1 0 10H7A5 5 0 0 1 7 7M19 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',

  file:
    'M6 3h8l4 4v14H6zM14 3v5h4M9 13h6M9 17h6',

  image:
    'M3 4h18v16H3zM3 17l5-5 4 4 3-3 6 6M17 8h.01',

  signature:
    'M3 18c4-10 8-13 9-10s-5 10-2 10 5-6 7-4 0 4 4 2M3 22h18',

  rating:
    'm12 3 2.8 5.8 6.4.9-4.6 4.5 1.1 6.4-5.7-3-5.7 3 1.1-6.4-4.6-4.5 6.4-.9z',

  slider:
    'M4 6h16M4 12h16M4 18h16M8 3v6M16 9v6M10 15v6',

  hidden:
    'M3 3l18 18M10 10a3 3 0 0 0 4 4M2 12s4-7 10-7 10 7 10 7-2 3-5 5',

  calculated:
    'M5 3h14v18H5zM8 7h8M8 12h2M14 12h2M8 16h2M14 16h2'

};


/* ==========================================================
   STRUCTURAL ELEMENT ICONS
   ========================================================== */

const LAYOUT_ICONS: Record<LayoutNode['type'], string> = {

  heading:
    'M5 4v16M19 4v16M5 12h14',

  paragraph:
    'M20 4H9a5 5 0 0 0 0 10h3M12 4v16M17 4v16',

  divider:
    'M3 12h18',

  section:
    'M3 4h18v16H3zM3 9h18',

  columns:
    'M3 4h18v16H3zM12 4v16'

};


const GROUP_ICON =
  'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z';


/* ==========================================================
   COMPONENT
   ========================================================== */

@Component({

  selector: 'app-field-palette',

  standalone: true,

  imports: [

    CdkDrag,

    CdkDragHandle,

    CdkDragPreview,

    CdkDropList,

    CdkScrollable

  ],

  templateUrl: './field-palette.html',

  host: {

    class: 'block h-full w-full min-w-0'

  }

})
export class FieldPalette {


  /* ========================================================
     COMPONENT INPUTS
     ======================================================== */

  // Unique CDK drop-list identifier.
  readonly paletteId = input('form-field-palette');


  // IDs of the canvas containers that accept palette items.
  readonly connectedDropLists = input<string[]>([]);


  // Disable interaction when required by the parent.
  readonly disabled = input(false);


  // Allow structural elements to be shown or hidden.
  readonly showStructure = input(true);


  /* ========================================================
     COMPONENT OUTPUTS
     ======================================================== */

  // Emitted when an item is selected using click-to-add.
  readonly itemSelected = output<PaletteItem>();


  /* ========================================================
     LOCAL STATE
     ======================================================== */

  readonly searchQuery = signal('');


  readonly draggingItemId = signal<string | null>(null);


  readonly dragEnabled = computed(() =>

    !this.disabled()

    && this.connectedDropLists().length > 0

  );


  /* ========================================================
     PALETTE CATEGORIES
     ======================================================== */

  readonly categories: {

    key: PaletteCategory;

    label: string;

  }[] = [

    {

      key: 'basic',

      label: 'Basic Fields'

    },

    {

      key: 'selection',

      label: 'Selection Fields'

    },

    {

      key: 'dateTime',

      label: 'Date and Time'

    },

    {

      key: 'business',

      label: 'Business Fields'

    },

    {

      key: 'advanced',

      label: 'Advanced Fields'

    },

    {

      key: 'system',

      label: 'System Fields'

    },

    {

      key: 'structure',

      label: 'Structure'

    }

  ];


  /* ========================================================
     LOAD FIELDS DIRECTLY FROM THE REGISTRY
     ======================================================== */

  readonly fieldItems: PaletteFieldItem[] = (

    Object.keys(FIELD_REGISTRY) as FieldType[]

  ).map(type => ({

    source: 'palette',

    kind: 'field',

    id: `field-${type}`,

    type,

    label: FIELD_REGISTRY[type].label,

    category: FIELD_REGISTRY[type].category,

    icon: FIELD_ICONS[type]

  }));


  /* ========================================================
     STRUCTURAL ELEMENTS
     ======================================================== */

  readonly structureItems: (

    PaletteGroupItem | PaletteLayoutItem

  )[] = [

    {

      source: 'palette',

      kind: 'group',

      id: 'structure-group',

      type: 'group',

      label: 'Reusable Group',

      category: 'structure',

      icon: GROUP_ICON

    },

    {

      source: 'palette',

      kind: 'layout',

      id: 'structure-section',

      type: 'section',

      label: 'Section',

      category: 'structure',

      icon: LAYOUT_ICONS.section

    },

    {

      source: 'palette',

      kind: 'layout',

      id: 'structure-columns',

      type: 'columns',

      label: 'Columns',

      category: 'structure',

      icon: LAYOUT_ICONS.columns

    },

    {

      source: 'palette',

      kind: 'layout',

      id: 'structure-heading',

      type: 'heading',

      label: 'Heading',

      category: 'structure',

      icon: LAYOUT_ICONS.heading

    },

    {

      source: 'palette',

      kind: 'layout',

      id: 'structure-paragraph',

      type: 'paragraph',

      label: 'Paragraph',

      category: 'structure',

      icon: LAYOUT_ICONS.paragraph

    },

    {

      source: 'palette',

      kind: 'layout',

      id: 'structure-divider',

      type: 'divider',

      label: 'Divider',

      category: 'structure',

      icon: LAYOUT_ICONS.divider

    }

  ];


  /* ========================================================
     COMPLETE PALETTE ITEMS
     ======================================================== */

  readonly allItems = computed<PaletteItem[]>(() =>

    this.showStructure()

      ? [

          ...this.fieldItems,

          ...this.structureItems

        ]

      : [

          ...this.fieldItems

        ]

  );


  /* ========================================================
     SEARCH FUNCTIONALITY
     ======================================================== */

  readonly filteredItems = computed(() => {

    const query = this.searchQuery()

      .trim()

      .toLowerCase();


    if (!query) {

      return this.allItems();

    }


    return this.allItems().filter(item => {

      const categoryLabel = this.categories.find(

        category => category.key === item.category

      )?.label ?? '';


      return (

        item.label.toLowerCase().includes(query)

        || item.type.toLowerCase().includes(query)

        || categoryLabel.toLowerCase().includes(query)

      );

    });

  });


  /* ========================================================
     GROUP FILTERED ITEMS BY CATEGORY
     ======================================================== */

  readonly sections = computed<PaletteSection[]>(() => {

    const items = this.filteredItems();


    return this.categories.map(category => ({

      key: category.key,

      label: category.label,

      items: items.filter(

        item => item.category === category.key

      )

    })).filter(

      section => section.items.length > 0

    );

  });


  /* ========================================================
     PALETTE STATISTICS
     ======================================================== */

  readonly totalFields = this.fieldItems.length;


  readonly totalItems = computed(

    () => this.allItems().length

  );


  readonly visibleItems = computed(

    () => this.filteredItems().length

  );


  /* ========================================================
     SEARCH EVENT HANDLING
     ======================================================== */

  updateSearch(value: string): void {

    this.searchQuery.set(value);

  }


  clearSearch(): void {

    this.searchQuery.set('');

  }


  /* ========================================================
     CLICK-TO-ADD

     No field definitions are created inside the palette.
     The parent receives the selected item.
     ======================================================== */

  selectItem(item: PaletteItem): void {

    if (

      this.disabled()

      || this.draggingItemId() !== null

    ) {

      return;

    }


    this.itemSelected.emit(item);

  }


  /* ========================================================
     DRAG LIFECYCLE
     ======================================================== */

  onDragStarted(item: PaletteItem): void {

    this.draggingItemId.set(item.id);

  }


  onDragEnded(): void {

    this.draggingItemId.set(null);

  }


  /* ========================================================
     DROP-LIST ENTRY RESTRICTION

     Prevent existing canvas nodes from being dropped
     into the field palette.
     ======================================================== */

  readonly allowPaletteEntry = (

    drag: CdkDrag<unknown>

  ): boolean => {

    const data = drag.data;


    return (

      typeof data === 'object'

      && data !== null

      && 'source' in data

      && data.source === 'palette'

    );

  };

}
