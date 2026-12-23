---
layout: page
title: "Moka Lab: the Physics of a Moka Pot"
description: A 3D simulation of a stovetop moka pot, from cold water to the gurgle, that you can play with in your browser
img: /assets/img/projects/moka-lab-thumb.png
importance: 1
category: work
client: Personal project
short_title: Moka pot, simulated in 3D
result: Try a full brew in your browser
expertise:
  - Computational Fluid Dynamics
  - Multiphysics Simulations
  - Software Development
---

{% include moka_lab.liquid %}

## What the simulations show

- **The coffee bed sets the pressure.** A finer grind or a harder tamp halves the permeability of the bed. The peak pressure rises from 1.33 to about 1.95 bar, and the gurgle comes about 9 s later.
- **The stove sets the clock.** The gurgle comes at 106 s on 600 W and at 193 s on 300 W.
- **Grind matters most for taste.** Extraction is 25% with the finest grind and 14% with the coarsest. Tamping and heat move it by only 1 to 2 points.
- **The start of the brew carries most of the flavour.** The first third of the coffee holds about 80% of what dissolves.

<div class="moka-table" markdown="1">

| Brew          | First coffee [s] | Gurgle [s] | Peak pressure [bar] | Coffee [ml] | Extraction [%] | Strength [%] |
| ------------- | ---------------: | ---------: | ------------------: | ----------: | -------------: | -----------: |
| Baseline      |              117 |        154 |                1.33 |         140 |           20.0 |         2.16 |
| Finer grind   |              123 |        162 |                1.92 |         137 |           25.3 |         2.74 |
| Coarser grind |              111 |        141 |                1.03 |         136 |           13.8 |         1.49 |
| Harder tamp   |              124 |        164 |                1.99 |         137 |           21.0 |         2.27 |
| Lighter tamp  |              110 |        141 |                1.01 |         137 |           18.3 |         1.97 |
| Low heat      |              148 |        193 |                1.16 |         135 |           20.4 |         2.25 |
| High heat     |               83 |        106 |                1.78 |         139 |           18.0 |         1.90 |

</div>

The baseline is 150 ml of water at 20 °C and 16 g of coffee on a 400 W stove. Each other brew changes one setting.

## How it works

The pot is a sealed boiler with a funnel that reaches almost to its floor. As the water heats, vapour and expansion push it up the funnel, through the coffee and into the upper chamber. When the water level falls below the funnel, steam bursts through with it. That is the gurgle.

<div class="moka-table" markdown="1">

| Part          | Model                                                                                                                                     |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Flow          | OpenFOAM 14, compressible two-phase water and air (volume of fluid), laminar, with energy                                                 |
| Boiler        | Custom source term: stove heat, wall heat capacity, heat loss, evaporation at the surface and boiling at the floor                        |
| Coffee bed    | Porous zone with Ergun (Darcy-Forchheimer) resistance, set by grain size and porosity                                                     |
| Filter plates | High-permeability porous zones                                                                                                            |
| Geometry      | Hexagonal 3-cup pot, solved as a 60° periodic sector of 20,391 cells                                                                      |
| Extraction    | One-dimensional two-pool kinetic model, after [Moroney et al. (2015)](https://doi.org/10.1016/j.ces.2015.06.003), run on the flow results |

</div>

The baseline takes 5.8 hours on a Raspberry Pi 5. The estimate above skips that: it is a set of power laws in stove power, bed permeability and grain size, fitted to the seven runs.

## How far to trust it

- **It has not been compared with a real brew yet.** There is no measured pressure, flow or temperature behind it, so use it to compare settings rather than to predict your own pot.
- **The extraction model is not calibrated.** Its diffusion rate was set so that the baseline gives a typical 20%.
- **The numerics are steady.** A mesh 1.33 times finer, half the time step and a slower boiling rate move the timings by 5% or less, which is smaller than the effects above.
- **The pot is generic.** It has the typical dimensions of a 3-cup pot, not those of one brand.

## From green bean to cup

The moka pot is one part of a larger project. This 70-second video shows the rest: roasting, grinding, two hand presses and an espresso shot followed grain by grain. It has captions and no sound.

<video class="moka-video" controls preload="none" playsinline poster="/assets/img/projects/moka-lab-video.jpg" aria-label="Captioned tour of the coffee simulations, from roasting to espresso">
  <source src="/assets/video/moka-lab-full-project.mp4" type="video/mp4">
</video>
