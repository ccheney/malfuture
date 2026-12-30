// Open a sightline through the sandbox while retaining the generated skyline.
export function clearGround(sim, x0, z0, x1, z1) {
  for (const prop of sim.map.props) {
    if (prop.x < x0 || prop.x > x1 || prop.z < z0 || prop.z > z1) continue;
    prop.state = 'destroyed';
    prop.scale = prop.hp = 0;
    prop.blocksPath = false;
    sim._unlockDemolishedTiles(prop.blockedTiles);
  }
  sim.pathfinder.updatePropObstacles(sim.destructibleProps);
  sim.propsVersion++;
}
