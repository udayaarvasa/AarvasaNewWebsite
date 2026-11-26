import { BLEND_NORMAL, CULLFACE_NONE, Entity, Mesh, MeshInstance, StandardMaterial, type AppBase } from "playcanvas";
import { extrudePrism, pickVolume, type Ray, type VolumeHit } from "../../explore/floor-geometry";
import type { RGB, ViewerFloorLayer, ViewerFloorVolume } from "../types";

/**
 * The floors of a building model, drawn over it.
 *
 * Additive by construction: the layer is its own entity beside the model, one
 * translucent prism built on first highlight for each selectable floor. The model's meshes, materials and bounds are never touched, so
 * a model shown without a layer renders exactly as it did before this existed.
 *
 * The prisms test depth but do not write it: a highlighted floor is hidden by
 * whatever stands in front of it (the other tower, the podium edge), the same
 * way the floor itself is, and never punches through the model.
 */

const HOVER_OPACITY = 0.4;
const SELECTED_OPACITY = 0.62;

function highlightMaterial(color: RGB, opacity: number): StandardMaterial {
  const material = new StandardMaterial();
  material.useLighting = false;
  material.useSkybox = false;
  material.useFog = false;
  material.useTonemap = false;
  material.diffuse.set(0, 0, 0);
  material.emissive.set(color[0], color[1], color[2]);
  material.opacity = opacity;
  material.blendType = BLEND_NORMAL;
  material.depthWrite = false;
  material.cull = CULLFACE_NONE;
  // The band sits just outside the facade; the bias settles any face that coincides with it.
  material.depthBias = -1;
  material.slopeDepthBias = -1;
  material.update();
  return material;
}

export class FloorLayerRuntime {
  private readonly root = new Entity("floor-layer");
  private readonly instances = new Map<string, MeshInstance>();
  private readonly volumes: readonly ViewerFloorVolume[];
  private readonly hover: StandardMaterial;
  private readonly selected: StandardMaterial;

  constructor(private readonly app: AppBase, layer: ViewerFloorLayer, accent: RGB) {
    this.volumes = layer.volumes;
    this.hover = highlightMaterial(accent, HOVER_OPACITY);
    this.selected = highlightMaterial(accent, SELECTED_OPACITY);

    app.root.addChild(this.root);
  }

  private showVolume(id: string | null, material: StandardMaterial): void {
    if (!id) return;
    let instance = this.instances.get(id);
    if (!instance) {
      const volume = this.volumes.find((v) => v.id === id && v.selectable);
      if (!volume) return;
      const geometry = { positions: [] as number[], normals: [] as number[], indices: [] as number[] };
      for (const footprint of volume.footprints) extrudePrism(footprint, volume.y0, volume.y1, geometry);
      if (!geometry.indices.length) return;
      const mesh = new Mesh(this.app.graphicsDevice);
      mesh.setPositions(geometry.positions);
      mesh.setNormals(geometry.normals);
      mesh.setIndices(geometry.indices);
      mesh.update();
      instance = new MeshInstance(mesh, material);
      const entity = new Entity(id);
      entity.addComponent("render", { meshInstances: [instance], castShadows: false, receiveShadows: false });
      this.root.addChild(entity);
      this.instances.set(id, instance);
    }
    instance.material = material;
    instance.visible = true;
  }

  /** The nearest volume a ray (in model space) enters. */
  pick(ray: Ray): VolumeHit | null {
    return pickVolume(ray, this.volumes);
  }

  setState(state: { hoverId: string | null; selectedId: string | null }): void {
    for (const instance of this.instances.values()) instance.visible = false;
    if (state.hoverId !== state.selectedId) this.showVolume(state.hoverId, this.hover);
    this.showVolume(state.selectedId, this.selected);
  }

  setAccent(accent: RGB): void {
    this.hover.emissive.set(accent[0], accent[1], accent[2]);
    this.selected.emissive.set(accent[0], accent[1], accent[2]);
    this.hover.update();
    this.selected.update();
  }

  destroy(): void {
    this.root.destroy();
    this.hover.destroy();
    this.selected.destroy();
    this.instances.clear();
  }
}
