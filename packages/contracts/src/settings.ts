import type {
  ImageModelSettings,
  ImageModelTestResult,
  SaveImageModelSettings,
  SaveImageModelResult,
} from "./image-model-settings";
import type {
  SaveTextModelSettings,
  SaveTextModelResult,
  TextModelSettings,
  TextModelTestResult,
} from "./text-model-settings";

/** 本机设置入口（FR-SET-01、FR-SET-02、FR-SET-03）；密钥不经过这里。 */
export interface SettingsBridge {
  readTextModel(): Promise<TextModelSettings>;
  saveTextModel(request: SaveTextModelSettings): Promise<SaveTextModelResult>;
  testTextModel(expectedRevision: string): Promise<TextModelTestResult>;
  readImageModel(): Promise<ImageModelSettings>;
  saveImageModel(
    request: SaveImageModelSettings,
  ): Promise<SaveImageModelResult>;
  testImageModel(expectedRevision: string): Promise<ImageModelTestResult>;
}
