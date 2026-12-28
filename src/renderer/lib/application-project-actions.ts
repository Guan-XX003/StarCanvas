// Project changes share the interactive project state. The caller cannot
// supply project records, paths, group membership, storage keys or callbacks.
type Project = { id: string; name?: string; groupId?: string };
type State = {
  ready: boolean; projects: Project[]; projectId: string;
  storage: {getWithStatus(keys: string[]): Promise<any>; set(values: object): Promise<void>};
  activate(id: string, created?: Project): void;
};
const fail = (code: string): never => { throw Object.assign(Error(code), {code}); };

export function prepareProjectAction(read: () => State, operation: string, args: any) {
  const before = read();
  if (!before.ready || !before.storage?.getWithStatus || !before.projects.some(p=>p.id===before.projectId))
    fail('PLAN_CANVAS_NOT_READY');
  const creating = operation === 'projects.create';
  if (!creating && operation !== 'projects.open') fail('OPERATION_UNSUPPORTED');
  if (creating && before.projects.length >= 2000) fail('OPERATION_LIMIT');
  const target = creating ? null : before.projects.find(p=>p.id===args.targetId);
  if (!creating && !target) fail('OPERATION_NOT_FOUND');
  const unique = (rows: Project[]) => rows.length === new Set(rows.map(p=>p.id)).size;
  if (!unique(before.projects)) fail('OPERATION_STATE_CHANGED');
  const verify = () => {
    const current = read();
    if (!current.ready || current.projects !== before.projects || current.projectId !== before.projectId)
      fail('PLAN_STALE');
  };
  return {
    // Review stays inside the app. Never return the user's other project names.
    review: creating ? {kind:operation,name:args.name} : {kind:operation,targetId:target!.id},
    async commit(guard: () => void) {
      guard(); verify();
      const {storage,projects} = before;
      const stored = await storage.getWithStatus(['projects']);
      if (!stored?.reliable) fail('OPERATION_STATE_CHANGED');
      const existing = stored.values?.projects;
      const initial = projects.length===1 && projects[0].id==='default' &&
        (existing===undefined || (Array.isArray(existing) && !existing.length));
      if (!initial && JSON.stringify(existing)!==JSON.stringify(projects)) fail('OPERATION_STATE_CHANGED');
      const created = creating ? {id:'proj-'+crypto.randomUUID(),name:args.name,groupId:''} : undefined;
      const id = created?.id ?? target!.id;
      guard(); verify();
      // Enqueue storage and React state updates in the same turn. A failure
      // after dispatch must never prompt automatic creation of a second project.
      try {
        const write = created ? storage.set({projects:[...projects,created]}) : undefined;
        before.activate(id,created);
        await write;
        const until = Date.now()+5000;
        while (Date.now()<until) {
          if (read().projectId===id && read().projects.some(p=>p.id===id)) {
            const check=await storage.getWithStatus(['projects','lastOpenedProjectId']);
            if(check?.reliable && check.values.lastOpenedProjectId===id &&
                (initial && !creating || check.values.projects?.some((p:Project)=>p.id===id && (!created || p.name===created.name))) &&
                read().projectId===id) return {projectId:id,created:creating,active:true,generationStarted:false};
          }
          await new Promise(resolve=>setTimeout(resolve,80));
        }
      } catch { /* Storage or UI might already have committed. */ }
      fail('OPERATION_OUTCOME_UNKNOWN');
    },
  };
}
