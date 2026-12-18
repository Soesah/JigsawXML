import './jigsaw-xml.css';
export { JigsawXML } from './jigsaw-xml';
export type { JigsawSaveDetail, JigsawChangeDetail, JigsawDirtyChangeDetail, JigsawValidationError, JigsawErrorDetail, JigsawXMLEventMap } from './jigsaw-xml';
export type { EditorConfiguration, NodeConfig, AttributeConfig, ValueChoice, ValueConfiguration, InsertPositionConfiguration,
  EditorRole, TextEditorRole, TableRole, SectionRole, ElementReference, RoleTargetConfiguration,
  DefaultChildConfiguration, SplitCleanupConfiguration } from './node-config/node-configuration';
export type { TranslationCatalog, TranslationDictionary, TranslationKey } from './i18n';
export { englishMessages } from './i18n';
export type { ExpandedName, ChangeAttribute, ChangeSnapshot, ChangeOperation, ChangeHook } from './change-hook';
export type { JigsawPickerKind, JigsawPickerItem, JigsawPickerCapabilities, JigsawPickerSearchDetail } from './picker';
