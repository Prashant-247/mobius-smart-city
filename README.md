# MOBIUS — Intelligent Smart City Traffic Simulation

> A 3D smart-city simulation exploring how intelligent traffic management can improve urban mobility, reduce congestion, and prioritize emergency response.

MOBIUS is an interactive smart-city project that combines a detailed 3D urban environment with the concept of intelligent, adaptive traffic management. The project aims to demonstrate how traffic signals, vehicle behavior, emergency prioritization, and real-time road conditions can work together to create a more efficient urban transportation system.

The project features a low-poly 3D city with multiple districts, interconnected roads, traffic infrastructure, vehicles, pedestrians, and an interactive city overview.

**Live Demo:** [Explore MOBIUS](https://mobius01.vercel.app/)

---

## Project Overview

Modern cities face increasing traffic congestion, inefficient signal timing, delayed emergency response, and unpredictable road conditions. Traditional fixed-time traffic signals cannot always adapt to changing traffic demand.

MOBIUS explores an intelligent approach to urban traffic management through a simulated city environment where traffic conditions can be observed, analyzed, and managed by adaptive traffic-control agents.

The long-term vision is to create a simulation in which traffic signals respond dynamically to road conditions, vehicles follow realistic movement rules, and special events trigger coordinated traffic-management strategies.

---

## Key Features

### Interactive 3D Smart City

- Detailed low-poly urban environment
- Multiple interconnected city districts
- Roads, intersections, bridges, and pedestrian crossings
- Buildings, public infrastructure, and urban landmarks
- Vehicles and pedestrian elements
- Interactive city navigation
- Environment and camera viewing controls

### Urban Districts

The city is organized into different areas representing essential urban infrastructure:

- Downtown
- Railway Hub
- Hospital & Emergency
- School & Campus
- Commercial District
- Residential District
- Industrial & Port
- Parks & River
- Eco & Energy

Each district contributes to the overall city layout and provides a setting for different traffic-management situations.

### Intelligent Traffic Management — Development Focus

MOBIUS is being developed toward an adaptive traffic-management simulation featuring:

- Traffic-light agents that respond to changing traffic conditions
- Dynamic signal timing based on vehicle queues and waiting times
- Emergency vehicle priority
- Congestion monitoring
- Pedestrian crossing management
- Traffic coordination between connected intersections

These capabilities represent the simulation's development direction and are being implemented progressively.

---

## Planned Simulation Scenarios

The project is designed to support several traffic situations that demonstrate how adaptive traffic management can respond to real-world urban challenges.

| Scenario | Description |
|---|---|
| Normal City Traffic | Simulates regular vehicle movement and traffic flow |
| Rush Hour | Introduces increased traffic demand and congestion |
| Ambulance Emergency | Prioritizes emergency vehicles through intersections |
| Accident & Road Closure | Simulates blocked roads and traffic disruption |
| School Rush | Focuses on pedestrian safety and school-area traffic |
| Railway Crossing | Models traffic control near a railway crossing |

These scenarios will provide a way to compare traffic behavior under different conditions and demonstrate the value of adaptive decision-making.

---

## Technology Stack

The project uses a web-based 3D simulation approach.

- **JavaScript** — Simulation and application logic
- **Vite** — Development server and build tooling
- **Three.js / WebGL** — 3D graphics and interactive environment
- **HTML & CSS** — Application structure and interface
- **GLB / glTF** — 3D model assets
- **Vercel** — Deployment and hosting
- **GitHub** — Source code and version control

---

## Getting Started

Follow these steps to run MOBIUS locally.

### Prerequisites

Make sure you have the following installed:

- [Node.js](https://nodejs.org/)
- npm (included with Node.js)
- [Git](https://git-scm.com/)

### 1. Clone the repository

```bash
git clone https://github.com/Prashant-247/mobius-smart-city.git
```

### 2. Navigate to the project directory

```bash
cd mobius-smart-city
```

### 3. Install dependencies

```bash
npm install
```

### 4. Start the development server

```bash
npm run dev
```

Open the local URL displayed in your terminal to explore the simulation.

### 5. Build for production

```bash
npm run build
```

The production build is generated in the `dist` directory.

---

## 3D Assets

The project uses low-poly 3D assets to create a visually engaging and lightweight urban environment.

The city environment was assembled using modular city assets, including road pieces, buildings, vehicles, traffic infrastructure, and public-service structures.

The visual environment is designed to provide a foundation for traffic simulation and intelligent-agent experimentation.

---

## Project Architecture — Planned Direction

The simulation is being developed around modular components:

```text
MOBIUS
│
├── 3D City Environment
│   ├── Buildings and Districts
│   ├── Roads and Intersections
│   └── Urban Infrastructure
│
├── Traffic Simulation
│   ├── Vehicle Movement
│   ├── Vehicle Spawning
│   └── Road Network
│
├── Intelligent Traffic Agents
│   ├── Traffic Signal Control
│   ├── Congestion Analysis
│   └── Emergency Prioritization
│
├── Scenario Manager
│   ├── Rush Hour
│   ├── Emergency Events
│   └── Road Disruptions
│
└── Analytics and Visualization
    ├── Traffic Metrics
    ├── Congestion Heatmap
    └── Simulation Insights
```

This modular structure is intended to make the simulation easier to extend, test, and improve.

---

## Future Development

The planned development roadmap includes:

- Realistic lane-based vehicle movement
- Vehicle acceleration, braking, and following behavior
- Road-network and intersection logic
- Adaptive traffic-light decision-making
- Emergency vehicle routing and signal priority
- Pedestrian crossing behavior
- Road closure and rerouting scenarios
- Railway crossing coordination
- Live congestion heatmaps
- Traffic analytics and performance comparison
- Simulation replay and scenario controls

The goal is to evolve MOBIUS from an interactive 3D city environment into a functional intelligent traffic-management simulation.

---

## Project Goals

MOBIUS aims to:

1. Demonstrate how intelligent agents can support urban traffic management.
2. Explore adaptive traffic signal control in a simulated environment.
3. Visualize the relationship between traffic demand and congestion.
4. Model emergency vehicle prioritization and special traffic events.
5. Provide an interactive platform for experimenting with smart-city concepts.

---

## Limitations

MOBIUS is an educational and experimental simulation.

It is not a certified traffic-control system and is not intended to control real-world traffic infrastructure. Any traffic-management behavior implemented in the project is designed for demonstration and learning purposes.

---

## Contributing

Suggestions, feedback, and ideas for improving the simulation are welcome.

If you would like to contribute:

1. Fork the repository.
2. Create a feature branch.
3. Make your changes.
4. Submit a pull request.

---

## Acknowledgements

The project uses open-source low-poly city assets from the [kit-cidade-lowpoly](https://github.com/kayquer/kit-cidade-lowpoly) project.

Thanks to the creators and contributors who make reusable 3D assets available for educational and creative projects.

---

## Author

**MOBIUS — Intelligent Smart City Traffic Simulation**

Developed as an AI project exploring intelligent agents, urban mobility, and adaptive traffic management.

---

<p align="center">
  <b>Building smarter cities through intelligent simulation.</b>
</p>
