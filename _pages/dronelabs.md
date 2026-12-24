---
layout: page
permalink: /dronelabs/
title: DroneLabs
description: "Simulations of drone rotors in hover, compared with measurements, that you can turn, fly near the ground and look inside"
nav: true
nav_order: 1.6 # after CoffeeLabs
nav_direct: true # the homepage has no DroneLabs section, so its menu links to this page
---

{% include drone_labs.liquid %}

## Rotor CFD Workbench

These cases are set up, run and read in an app built for this project. It takes a rotor from its shape to the mesh, the simulation and the results, in one page.

<video class="moka-video" controls preload="none" playsinline poster="/assets/img/projects/drone-labs-video.jpg" aria-label="Captioned tour of the Rotor CFD Workbench">
  <source src="/assets/video/drone-labs-workbench.mp4" type="video/mp4">
</video>

<p class="drone-actions"><a class="btn btn-primary" href="/assets/drone-labs/workbench.html">Try the demo in your browser</a></p>

The demo is a 4 MB download and works best on a computer. It holds recorded runs, so you can set up a case and explore results, but it does not run new simulations.

## All results so far

<div class="moka-table drone-results" markdown="1">

| Case                                               | Result against measurement    | Status                      |
| -------------------------------------------------- | ----------------------------- | --------------------------- |
| APC 11x7, steady method (MRF)                      | Thrust −3.6%, torque +7.9%    | Validated                   |
| APC 11x7, sliding mesh                             | Thrust −1.9%, torque +7.9%    | Validated                   |
| APC 11x7 near the ground, 0.25 radii               | Thrust +8.5% against free air | Simulated, no measurement   |
| APC 11x7 near the ground, 0.5 radii                | Thrust +2.8% against free air | Simulated with both methods |
| Caradonna & Tung, steady method (MRF)              | Thrust −8%                    | Checked on a coarse mesh    |
| Caradonna & Tung, blade-element method             | Thrust +29%                   | Checked, too high           |
| SUI Endurance rotor, steady method (MRF)           | Thrust −15.6%                 | Older set-up, to be re-run  |
| SUI Endurance rotor, sliding mesh                  | No valid number               | Failed, to be re-run        |
| Quadrotor near ground, ceiling and walls, 66 cases | None yet                      | Set up, one short test run  |

</div>

The propeller measurements are from the [UIUC Propeller Data Site](https://m-selig.ae.illinois.edu/props/volume-1/propDB-volume-1.html) (Brandt and Selig). The other two rotors were measured by NASA: Caradonna and Tung, _Experimental and Analytical Studies of a Model Helicopter Rotor in Hover_ (TM-81232, 1981), and Russell and others, _Wind Tunnel and Hover Performance Test Results for Multicopter UAS Vehicles_ (TM-2018-219758).

## How it works

<div class="moka-table" markdown="1">

| Part           | Method                                                                                                 |
| -------------- | ------------------------------------------------------------------------------------------------------ |
| Flow           | OpenFOAM v2412, incompressible air, k-ω SST turbulence model with wall functions                       |
| Steady (MRF)   | The blades stand still and the air around them is solved in a rotating frame. About 1 hour on 4 cores  |
| Sliding mesh   | The mesh around the blades really turns, 10 revolutions in small time steps. About 18 hours on 4 cores |
| Blade-element  | Each blade section is treated as an airfoil, with the inflow from momentum theory. Seconds             |
| Propeller mesh | 342,000 cells, finest at the blades, in a 2.8 m cube open on all sides                                 |

</div>

The steady method gives the same torque as the sliding mesh and 1.8% less thrust, for a small part of the computing time. That is why it is the one used for the ground and quadrotor studies.

## How far to trust it

- **One propeller is validated, at one speed.** The APC 11x7 at 5,000 RPM agrees with the measured thrust within 4%. Other shapes and speeds need their own check.
- **Torque is too high.** The error is 8% with both methods, so power and flight time would be estimated on the pessimistic side.
- **Ground effect has no measurement behind it.** The two methods agree at half a radius, but no test of this propeller near the ground was available. Differences below 1%, such as those at 2 and 4 radii, are within the scatter of the method.
- **The mesh is modest.** In a study with three meshes, thrust changed by 2.4% from the coarsest to the finest. That study used an earlier, thinner rotating zone.
- **The rotating zone matters more than the mesh.** A zone that is too thin lost up to 35% of the thrust, which is what spoiled the early SUI Endurance run.
