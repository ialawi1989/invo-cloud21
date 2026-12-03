import { Component, inject, signal, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { MODAL_REF, MODAL_DATA } from '../../../../../shared/modal/utils/modal.tokens';
import { ModalRef } from '../../../../../shared/modal/services/modal.service';
import { ContentField, ContentFieldType, ContentFieldOption } from '../../models/content-library.model';
import { ContentLibraryService } from '../../services/content-library.service';
import { Website } from '../../../models/website.model';
import { TooltipDirective } from '../../../../../shared/directives/tooltip.directive';

type FieldStep = 'choose-type' | 'configure';
type ConfigTab  = 'settings' | 'validations' | 'default';

interface FieldTypeCard { type: ContentFieldType; label: string; desc: string; svgPath: string; section: 'essentials' | 'media' | 'time'; }

const FIELD_CARDS: FieldTypeCard[] = [
  // ── Essentials ──
  { section: 'essentials', type: 'text',            label: 'Text',            desc: 'Titles, paragraph',                  svgPath: '<path d="M4 7V4h16v3"/><path d="M9 20h6"/><path d="M12 4v16"/>' },
  { section: 'essentials', type: 'rich-text',       label: 'Rich text',       desc: 'Text with formatting',               svgPath: '<path d="M4 6h16M4 10h12M4 14h8M4 18h10"/>' },
  { section: 'essentials', type: 'rich-content',    label: 'Rich content',    desc: 'Text with links and media',          svgPath: '<rect x="3" y="4" width="18" height="16" rx="2"/><line x1="3" y1="10" x2="21" y2="10"/><line x1="7" y1="14" x2="15" y2="14"/>' },
  { section: 'essentials', type: 'url',             label: 'URL',             desc: 'Links',                              svgPath: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>' },
  { section: 'essentials', type: 'email',           label: 'Email',           desc: 'Email addresses',                    svgPath: '<path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/>' },
  { section: 'essentials', type: 'number',          label: 'Number',          desc: 'ID, rating, order number',           svgPath: '<line x1="4" y1="9" x2="20" y2="9"/><line x1="4" y1="15" x2="20" y2="15"/><line x1="10" y1="3" x2="8" y2="21"/><line x1="16" y1="3" x2="14" y2="21"/>' },
  { section: 'essentials', type: 'tags',            label: 'Tags',            desc: 'Tagging items, filters',             svgPath: '<path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/>' },
  { section: 'essentials', type: 'boolean',         label: 'Boolean',         desc: 'Yes or no, true or false',           svgPath: '<rect x="3" y="7" width="18" height="10" rx="5"/><rect x="13" y="9" width="6" height="6" rx="3" fill="currentColor"/>' },
  { section: 'essentials', type: 'reference',       label: 'Reference',       desc: 'Link to another collection',         svgPath: '<rect x="3" y="4" width="7" height="16" rx="1"/><rect x="14" y="4" width="7" height="16" rx="1"/><line x1="10" y1="12" x2="14" y2="12"/>' },
  { section: 'essentials', type: 'multi-reference', label: 'Multi-reference', desc: 'Link to multiple items in another collection', svgPath: '<rect x="2" y="5" width="6" height="14" rx="1"/><rect x="9" y="5" width="6" height="14" rx="1"/><rect x="16" y="5" width="6" height="14" rx="1"/>' },
  { section: 'essentials', type: 'color',           label: 'Color',           desc: 'Pick a HEX color',                   svgPath: '<path d="M12 2C7 8 5 12 5 15a7 7 0 0 0 14 0c0-3-2-7-7-13z"/>' },
  { section: 'essentials', type: 'choice',          label: 'Choice',          desc: 'Pick one from a list',               svgPath: '<polyline points="9 11 12 14 22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>' },
  { section: 'essentials', type: 'multi-choice',    label: 'Multi-choice',    desc: 'Pick many from a list',              svgPath: '<polyline points="9 11 12 14 22 4"/><polyline points="9 17 12 20 22 10"/>' },

  // ── Media ──
  { section: 'media', type: 'image',          label: 'Image',             desc: 'Upload a single image',                      svgPath: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>' },
  { section: 'media', type: 'media-gallery',  label: 'Media gallery',     desc: 'Upload multiple images or videos',           svgPath: '<rect x="3" y="3" width="18" height="14" rx="2"/><circle cx="8" cy="9" r="1"/><polyline points="19 13 15 9 8 16"/><path d="M7 21h14"/>' },
  { section: 'media', type: 'video',          label: 'Video',             desc: 'Upload a single video',                      svgPath: '<polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2"/>' },
  { section: 'media', type: 'audio',          label: 'Audio',             desc: 'Upload an audio file',                       svgPath: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>' },
  { section: 'media', type: 'document',       label: 'Document',          desc: 'Add files to a collection',                  svgPath: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>' },
  { section: 'media', type: 'multi-document', label: 'Multiple documents',desc: 'Upload files, let visitors upload to collection', svgPath: '<path d="M16 4H8a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M16 4v4h4"/><path d="M4 8v12a2 2 0 0 0 2 2h10"/>' },

  // ── Time and location ──
  { section: 'time', type: 'date',     label: 'Date',          desc: 'Date of event, date added',          svgPath: '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>' },
  { section: 'time', type: 'datetime', label: 'Date and Time', desc: 'Scheduled events and appointments',  svgPath: '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><circle cx="16" cy="16" r="3"/><line x1="16" y1="14" x2="16" y2="16"/>' },
  { section: 'time', type: 'time',     label: 'Time',          desc: 'Opening hours',                      svgPath: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>' },
  { section: 'time', type: 'address',  label: 'Address',       desc: 'Location',                           svgPath: '<path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>' },
];

interface FormState {
  name: string; key: string; helpText: string; encrypted: boolean;
  required: boolean;
  cardinality: 'one' | 'many';
  referenceCollectionId: string;
  limitCharCount: boolean; minLength: number|null; maxLength: number|null;
  acceptSpecific: boolean; specificValues: string;
  limitRange: boolean; rangeMin: number|null; rangeMax: number|null;
  regex: string;
  limitItemCount: boolean; minItems: number|null; maxItems: number|null;
  defaultText: string; defaultBool: boolean; defaultNum: number|null;
  options: { label: string; value: string }[];
  newOption: string;
}

function blankForm(): FormState {
  return {
    name:'', key:'', helpText:'', encrypted: false,
    required: false,
    cardinality: 'one',
    referenceCollectionId: '',
    limitCharCount: false, minLength: null, maxLength: null,
    acceptSpecific: false, specificValues: '',
    limitRange: false, rangeMin: null, rangeMax: null,
    regex: '',
    limitItemCount: false, minItems: null, maxItems: null,
    defaultText: '', defaultBool: false, defaultNum: null,
    options: [], newOption: '',
  };
}

@Component({
  selector: 'app-manage-fields-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, TooltipDirective],
  styleUrl: './manage-fields-modal.component.scss',
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './manage-fields-modal.component.html'
})
export class ManageFieldsModalComponent implements OnInit {
  ref  = inject<ModalRef>(MODAL_REF);
  data = inject<{ collection: Website; field?: ContentField }>(MODAL_DATA);
  private cms       = inject(ContentLibraryService);
  private sanitizer = inject(DomSanitizer);

  fieldCards     = FIELD_CARDS;
  essentialCards = FIELD_CARDS.filter(c => c.section === 'essentials');
  mediaCards     = FIELD_CARDS.filter(c => c.section === 'media');
  timeCards      = FIELD_CARDS.filter(c => c.section === 'time');
  step         = signal<FieldStep>('choose-type');
  tab          = signal<ConfigTab>('settings');
  selectedType = signal<ContentFieldType>('text');
  saving       = signal(false);
  editingField: ContentField | null = null;
  collections  = signal<Website[]>([]);

  form: FormState = blankForm();

  ngOnInit(): void {
    this.cms.getCollections().then(c => this.collections.set(c));
    if (this.data.field) {
      this.editingField = this.data.field;
      this.selectedType.set(this.data.field.type);
      this.form.name        = this.data.field.name;
      this.form.key         = this.data.field.key;
      this.form.required    = this.data.field.required;
      this.form.cardinality = this.data.field.cardinality === 'many' ? 'many' : 'one';
      this.form.referenceCollectionId = this.data.field.referenceCollectionId || '';
      this.form.options     = (this.data.field.options ?? []).map(o => ({ label: o.label, value: o.value }));
      // Load validation constraints
      const fd = this.data.field as any;
      this.form.limitCharCount = fd.limitCharCount ?? false;
      this.form.minLength      = fd.minLength ?? null;
      this.form.maxLength      = fd.maxLength ?? null;
      this.form.acceptSpecific = fd.acceptSpecific ?? false;
      this.form.specificValues = fd.specificValues ?? '';
      this.form.limitRange     = fd.limitRange ?? false;
      this.form.rangeMin       = fd.rangeMin ?? null;
      this.form.rangeMax       = fd.rangeMax ?? null;
      this.form.regex          = fd.regex ?? '';
      this.form.limitItemCount = (fd.minItems != null || fd.maxItems != null);
      this.form.minItems       = fd.minItems ?? null;
      this.form.maxItems       = fd.maxItems ?? null;
      this.step.set('configure');
    }
  }

  selectedCard() {
    return FIELD_CARDS.find(c => c.type === this.selectedType()) ?? FIELD_CARDS[0];
  }

  svgHtml(path: string): SafeHtml {
    return this.sanitizer.bypassSecurityTrustHtml(path);
  }

  selectType(type: ContentFieldType): void {
    this.selectedType.set(type);
  }

  goToConfigure(): void {
    if (!this.editingField) {
      this.form = blankForm();
      this.form.name = this.selectedCard().label;
      this.onNameChange();
    }
    this.step.set('configure');
    this.tab.set('settings');
  }

  onNameChange(): void {
    this.form.key = this.form.name.toLowerCase().replace(/\s+/g, '_').replace(/[^a-z0-9_]/g, '');
  }

  toKey(label: string): string {
    return label.toLowerCase().replace(/\s+/g, '_').replace(/[^a-z0-9_]/g, '');
  }

  addOption(): void {
    this.form.options.push({ label: '', value: '' });
  }

  removeOption(i: number): void {
    this.form.options.splice(i, 1);
  }

  private applyConstraints(f: ContentField): void {
    const a = f as any;
    a.limitCharCount = this.form.limitCharCount;
    a.minLength      = this.form.limitCharCount ? this.form.minLength : null;
    a.maxLength      = this.form.limitCharCount ? this.form.maxLength : null;
    a.acceptSpecific = this.form.acceptSpecific;
    a.specificValues = this.form.acceptSpecific ? this.form.specificValues : '';
    a.limitRange     = this.form.limitRange;
    a.rangeMin       = this.form.limitRange ? this.form.rangeMin : null;
    a.rangeMax       = this.form.limitRange ? this.form.rangeMax : null;
    a.regex          = this.form.regex || '';
    a.minItems       = this.form.limitItemCount ? this.form.minItems : null;
    a.maxItems       = this.form.limitItemCount ? this.form.maxItems : null;
  }

  async save(): Promise<void> {
    if (!this.form.name.trim()) return;
    this.saving.set(true);
    try {
      const coll   = this.data.collection;
      const fields = [...(coll.template?.fields ?? [])];

      if (this.editingField) {
        const idx = fields.findIndex(f => f.id === this.editingField!.id);
        if (idx > -1) {
          const f        = Object.assign(new ContentField(), fields[idx]);
          f.name         = this.form.name;
          f.key          = this.form.key;
          f.type         = this.selectedType();
          f.required     = this.form.required;
          (f as any).cardinality = this.form.cardinality;
          f.options      = this.form.options.map(o => { const opt = new ContentFieldOption(); opt.label = o.label; opt.value = o.value; return opt; });
          f.referenceCollectionId = this.form.referenceCollectionId;
          this.applyConstraints(f);
          fields[idx]    = f;
        }
      } else {
        const f    = new ContentField();
        f.id       = 'f-' + Date.now();
        f.name        = this.form.name;
        f.key         = this.form.key;
        f.type        = this.selectedType();
        f.required    = this.form.required;
        (f as any).cardinality = this.form.cardinality;
        f.isVisible   = true;
        f.options     = this.form.options.map(o => { const opt = new ContentFieldOption(); opt.label = o.label; opt.value = o.value; return opt; });
        f.referenceCollectionId = this.form.referenceCollectionId;
        this.applyConstraints(f);
        fields.push(f);
      }

      coll.template.fields = fields;
      await this.cms.saveCollection(coll);
      this.ref.close({ saved: true, fields });
    } finally {
      this.saving.set(false);
    }
  }
}
