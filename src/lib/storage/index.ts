import { LocalJsonStore } from "@/lib/storage/localJsonStore";
import type { DataStore } from "@/lib/storage/types";

export type { DataStore } from "@/lib/storage/types";

let store: DataStore | undefined;

/**
 * 저장소 인스턴스를 가져온다.
 * 추후 구글 드라이브/옵시디언 연동 저장소가 추가되면
 * 환경 변수 등으로 이 함수 내부에서 구현체만 교체하면 된다.
 */
export function getStore(): DataStore {
  if (!store) {
    store = new LocalJsonStore();
  }
  return store;
}
