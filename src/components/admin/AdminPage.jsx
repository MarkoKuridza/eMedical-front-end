import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
    Box, Drawer, List, ListItem, ListItemButton, ListItemText,
    Typography, Button, Dialog, DialogTitle, DialogContent, DialogActions,
    TextField, MenuItem, Select, InputLabel, FormControl,
    Table, TablePagination, TableSortLabel, TableBody, TableCell, TableContainer, TableHead, TableRow,
    Paper, IconButton, Tooltip, Chip, Card, CardContent, Grid, Autocomplete
} from "@mui/material";
import { DatePicker } from "@mui/x-date-pickers/DatePicker";
import { LocalizationProvider } from "@mui/x-date-pickers/LocalizationProvider";
import { AdapterDayjs } from "@mui/x-date-pickers/AdapterDayjs";
import dayjs from "dayjs";
import "dayjs/locale/bs";
import {
    BarChart,
    Bar,
    XAxis,
    YAxis,
    CartesianGrid,
    Legend,
    Tooltip as ChartTooltip,
    ResponsiveContainer,
} from "recharts";
import DeleteIcon from "@mui/icons-material/Delete";
import EditIcon from "@mui/icons-material/Edit";
import AddIcon from "@mui/icons-material/Add";
import { useAuth } from "../../context/AuthContext";
import { useSnackbar } from "../../context/SnackbarContext";
import authService from "../../services/authService";
import ConfirmDialog from "../../context/ConfirmDialog";
import {
    getDoctors, getNurses, getPatients, getTeams, getAdminSummary,
    registerDoctor, registerNurse, registerPatient, createTeam,
    updateDoctor, updateNurse, updatePatient, updateTeam,
    deleteDoctor, deleteNurse, deletePatient, deleteTeam,
} from "../../services/adminService";
import { getAppointmentsByFilters } from "../../services/appointmentService";

const VIEWS = { SUMMARY: "summary", DOCTORS: "doctors", NURSES: "nurses", PATIENTS: "patients", TEAMS: "teams" };
const navItems = [
    { label: "Pregled", view: VIEWS.SUMMARY },
    { label: "Doktori", view: VIEWS.DOCTORS },
    { label: "Sestre", view: VIEWS.NURSES },
    { label: "Pacijenti", view: VIEWS.PATIENTS },
    { label: "Timovi", view: VIEWS.TEAMS },
    { label: "Odjavi se", view: null },
];

const emptyDoctor = { username: "", password: "", firstName: "", lastName: "", jmb: "", specialization: "", teamId: "" };
const emptyNurse = { username: "", password: "", firstName: "", lastName: "", jmb: "", teamId: "" };
const emptyPatient = { firstName: "", lastName: "", jmb: "", pioNumber: "", phoneNumber: "", address: "", teamId: "" };
const emptyTeam = { teamName: "" };

function Field({ label, name, value, onChange, type = "text", required = false }) {
    return (
        <TextField
            label={label} name={name} value={value ?? ""}
            onChange={onChange} type={type} required={required}
            fullWidth size="small"
        />
    );
}

function TeamSelect({ value, onChange, teams, name = "teamId", label = "Tim" }) {
    return (
        <FormControl fullWidth size="small">
            <InputLabel>{label}</InputLabel>
            <Select name={name} value={value ?? ""} label={label} onChange={onChange}>
                <MenuItem value=""><em>— bez tima —</em></MenuItem>
                {teams.map(t => (
                    <MenuItem key={t.teamId} value={t.teamId}>
                        {t.teamName}
                    </MenuItem>
                ))}
            </Select>
        </FormControl>
    );
}

const STATUS_COLORS = {
    SCHEDULED: "#1976d2",
    WAITING: "#ed6c02",
    IN_PROGRESS: "#9c27b0",
    PENDING_NURSE_COMPLETION: "#0288d1",
    COMPLETED: "#2e7d32",
    CANCELED: "#a32e2e",
    ARRIVED: "#00897b",
    EMERGENCY: "#f80000",
};

const STATUS_LABELS = {
    SCHEDULED: "Zakazan",
    WAITING: "Na čekanju",
    IN_PROGRESS: "U toku",
    PENDING_NURSE_COMPLETION: "Čeka završetak sestre",
    COMPLETED: "Završen",
    CANCELED: "Otkazan",
    ARRIVED: "Stigao",
    EMERGENCY: "Hitni slučaj",
};


function AppointmentChart({ doctors, nurses, patients, teams }) {

    const [startDate, setStartDate] = useState(
        dayjs().startOf("year")
    );

    const [endDate, setEndDate] = useState(dayjs());

    const [category, setCategory] = useState("");
    const [selectedPerson, setSelectedPerson] = useState(null);

    const [appointments, setAppointments] = useState([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const [searched, setSearched] = useState(false);

    const categories = [
        { value: "doctor", label: "Doktor" },
        { value: "nurse", label: "Medicinska sestra" },
        { value: "patient", label: "Pacijent" },
        { value: "team", label: "Tim" }
    ];

    const getOptions = () => {
        switch (category) {
            case "doctor":
                return doctors;
            case "nurse":
                return nurses;
            case "patient":
                return patients;
            case "team":
                return teams;
            default:
                return [];
        }
    };

    const getOptionId = (option) => {
        return category === "team"
            ? option.teamId
            : option.id;
    };

    const getOptionLabel = (option) => {
        if (category === "team") {
            return option.teamName || "";
        }

        return `${option.firstName || ""} ${option.lastName || ""} (${option.jmb || ""})`.trim();
    };

    const filterOptions = (options, { inputValue }) => {
        const search = inputValue.toLowerCase().trim();

        if (!search) return options;

        return options.filter(option => {

            if (category === "team") {
                return option.teamName
                    ?.toLowerCase()
                    .includes(search);
            }

            const firstName = option.firstName?.toLowerCase() || "";
            const lastName = option.lastName?.toLowerCase() || "";
            const fullName = `${firstName} ${lastName}`;
            const jmb = String(option.jmb || "").toLowerCase();

            return (
                firstName.includes(search) ||
                lastName.includes(search) ||
                fullName.includes(search) ||
                jmb.includes(search)
            );
        });
    };

    const handleCategoryChange = (event) => {
        setCategory(event.target.value);
        setSelectedPerson(null);
    };

    const fetchAppointments = async () => {

        if (!startDate || !endDate) {
            setError("Početni i završni datum su obavezni.");
            return;
        }

        if (!startDate.isValid() || !endDate.isValid()) {
            setError("Odaberite ispravne datume.");
            return;
        }

        if (startDate.isAfter(endDate, "day")) {
            setError("Početni datum ne može biti nakon završnog datuma.");
            return;
        }

        if (category && !selectedPerson) {
            setError("Odaberite osobu ili tim.");
            return;
        }

        setLoading(true);
        setError("");

        const filters = {
            startDate: startDate.format("YYYY-MM-DD"),
            endDate: endDate.format("YYYY-MM-DD"),

            doctorId: category === "doctor"
                ? getOptionId(selectedPerson) : null,

            nurseId: category === "nurse"
                ? getOptionId(selectedPerson) : null,

            patientId: category === "patient"
                ? getOptionId(selectedPerson) : null,

            teamId: category === "team"
                ? getOptionId(selectedPerson) : null
        };

        try {
            const data = await getAppointmentsByFilters(filters);

            setAppointments(Array.isArray(data) ? data : []);
            setSearched(true);

        } catch (err) {
            setError(
                err.response?.data?.message ||
                err.message ||
                "Greška pri učitavanju termina."
            );

            setAppointments([]);
            setSearched(false);

        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchAppointments();
    }, []);

    const resetFilters = () => {
        setStartDate(dayjs().startOf("year"));
        setEndDate(dayjs());

        setCategory("");
        setSelectedPerson(null);

        setAppointments([]);
        setError("");
        setSearched(false);
    };

    const chartData = Object.entries(
        appointments.reduce((counts, appointment) => {

            const date = dayjs(appointment.appointmentDate).format("DD.MM.YYYY");
            const status = appointment.appointmentStatus;

            if (!counts[date]) {
                counts[date] = { date };
            }

            if (status) {
                counts[date][status] =
                    (counts[date][status] || 0) + 1;
            }

            return counts;

        }, {})
    )
    .map(([date, values]) => values)
    .sort((a, b) =>
        dayjs(a.date, "DD.MM.YYYY").valueOf() -
        dayjs(b.date, "DD.MM.YYYY").valueOf()
    );

    const chartStatuses = Object.keys(STATUS_LABELS);

    return (
        <Card sx={{ mt: 4 }}>
            <CardContent>

                <Typography variant="h6" fontWeight={600} mb={3}>
                    Statistika termina
                </Typography>

                <Typography fontWeight={600} mb={2}>
                    Period pretrage
                </Typography>

                <LocalizationProvider
                    dateAdapter={AdapterDayjs}
                    adapterLocale="bs"
                >
                    <Grid container spacing={2} mb={3}>

                        <Grid item xs={12} sm={6}>
                            <DatePicker
                                label="Od datuma"
                                format="DD.MM.YYYY"
                                value={startDate}
                                onChange={setStartDate}
                                slotProps={{
                                    textField: {
                                        fullWidth: true,
                                        size: "small"
                                    }
                                }}
                            />
                        </Grid>

                        <Grid item xs={12} sm={6}>
                            <DatePicker
                                label="Do datuma"
                                format="DD.MM.YYYY"
                                value={endDate}
                                minDate={startDate || undefined}
                                onChange={setEndDate}
                                slotProps={{
                                    textField: {
                                        fullWidth: true,
                                        size: "small"
                                    }
                                }}
                            />
                        </Grid>

                    </Grid>
                </LocalizationProvider>

                <Typography fontWeight={600} mb={2}>
                    Dodatni kriterij pretrage
                </Typography>

                <Grid container spacing={2}>

                    <Grid item xs={12} sx={{width: "10%"}} md={6}>
                        <TextField
                            select
                            fullWidth
                            size="small"
                            label="Kategorija"
                            value={category}
                            onChange={handleCategoryChange}
                        >
                            <MenuItem value="">
                                Bez dodatnog filtera
                            </MenuItem>

                            {categories.map(item => (
                                <MenuItem
                                    key={item.value}
                                    value={item.value}
                                >
                                    {item.label}
                                </MenuItem>
                            ))}
                        </TextField>
                    </Grid>

                    {category && (
                        <Grid item xs={12} sx={{width: "27%"}} md={6}>
                            <Autocomplete
                                key={category}
                                options={getOptions()}
                                value={selectedPerson}
                                onChange={(event, newValue) => {
                                    setSelectedPerson(newValue);
                                }}
                                getOptionLabel={getOptionLabel}
                                filterOptions={filterOptions}
                                isOptionEqualToValue={(option, value) =>
                                    getOptionId(option) === getOptionId(value)
                                }
                                noOptionsText="Nema rezultata"
                                renderOption={(props, option) => (
                                    <li {...props} key={getOptionId(option)}>
                                        <Box>
                                            <Typography variant="body2">
                                                {getOptionLabel(option)}
                                            </Typography>

                                            {category !== "team" && (
                                                <Typography
                                                    variant="caption"
                                                    color="text.secondary"
                                                >
                                                    JMB: {option.jmb}
                                                </Typography>
                                            )}
                                        </Box>
                                    </li>
                                )}
                                renderInput={(params) => (
                                    <TextField
                                        {...params}
                                        size="small"
                                        label={
                                            categories.find(
                                                c => c.value === category
                                            )?.label
                                        }
                                        placeholder={
                                            category === "team"
                                                ? "Pretraži tim..."
                                                : "Ime, prezime ili JMB..."
                                        }
                                    />
                                )}
                            />
                        </Grid>
                    )}

                </Grid>

                <Box display="flex" gap={2} mt={3} mb={3}>

                    <Button
                        variant="contained"
                        onClick={fetchAppointments}
                        disabled={loading}
                    >
                        {loading ? "Učitavanje..." : "Pretraži"}
                    </Button>

                    <Button
                        variant="outlined"
                        color="secondary"
                        onClick={resetFilters}
                        disabled={loading}
                    >
                        Resetuj
                    </Button>

                </Box>

                {error && (
                    <Typography color="error" mb={2}>
                        {error}
                    </Typography>
                )}

                {loading && (
                    <Box display="flex" justifyContent="center" p={4}>
                        <Typography>
                            Učitavanje termina...
                        </Typography>
                    </Box>
                )}

                {!loading && searched && !error && (
                    <>
                        <Typography
                            variant="h4"
                            fontWeight={700}
                            mb={3}
                        >
                            Ukupno termina: {appointments.length}
                        </Typography>

                        <Typography variant="h6" mb={2}>
                            Broj termina po statusu
                        </Typography>

                        {chartData.length === 0 ? (
                            <Typography color="text.secondary">
                                Nema termina za odabrane kriterije.
                            </Typography>
                        ) : (
                            <Box sx={{ width: "100%", height: 450, minWidth: 0 }}>
                            <ResponsiveContainer width="100%" height="100%">
                                <BarChart
                                    data={chartData}
                                    margin={{
                                        top: 20,
                                        right: 20,
                                        left: 10,
                                        bottom: 60
                                    }}
                                >
                                <CartesianGrid strokeDasharray="3 3" />

                                <XAxis
                                    dataKey="date"
                                    angle={-35}
                                    textAnchor="end"
                                    interval="preserveStartEnd"
                                    height={75}
                                    tick={{ fontSize: 11 }}
                                />

                                <YAxis
                                    allowDecimals={false}
                                    label={{
                                        value: "Broj termina",
                                        angle: -90,
                                        position: "insideLeft"
                                    }}
                                />

                                    <ChartTooltip />

                                    <Legend />

                                    {chartStatuses.map(status => (
                                        <Bar
                                            key={status}
                                            dataKey={status}
                                            name={STATUS_LABELS[status]}
                                            stackId="appointments"
                                            fill={STATUS_COLORS[status] || "#757575"}
                                        />
                                    ))}

                                </BarChart>
                            </ResponsiveContainer>
                        </Box>
                        )}
                    </>
                )}

            </CardContent>
        </Card>
    );
}


//Summary
function SummaryView({ summary, doctors, nurses, patients, teams }) {
    const cards = [
        { label: "Doktori", value: summary?.doctors ?? doctors.length, color: "#1976d2" },
        { label: "Sestre", value: summary?.nurses ?? nurses.length, color: "#388e3c" },
        { label: "Pacijenti", value: summary?.patients ?? patients.length, color: "#f57c00" },
        { label: "Timovi", value: summary?.teams ?? teams.length, color: "#7b1fa2" },
    ];
    return (
        <Box>
            <Typography variant="h5" mb={3}>Pregled sistema</Typography>
            <Grid container spacing={3}>
                {cards.map(c => (
                    <Grid key={c.label}>
                        <Card sx={{ borderTop: `4px solid ${c.color}` }}>
                            <CardContent>
                                <Typography color="text.secondary" variant="body2">{c.label}</Typography>
                                <Typography variant="h3" sx={{ color: c.color, fontWeight: 700 }}>
                                    {c.value}
                                </Typography>
                            </CardContent>
                        </Card>
                    </Grid>
                ))}
            </Grid>

            <AppointmentChart
                doctors={doctors}
                nurses={nurses}
                patients={patients}
                teams={teams}
            />

            <Typography variant="h6" mt={4} mb={1}>Timovi i sastav</Typography>
            <TableContainer component={Paper}>
                <Table size="small">
                    <TableHead>
                        <TableRow>
                            <TableCell>Tim</TableCell>
                            <TableCell>Doktor</TableCell>
                            <TableCell>Pacijenti</TableCell>
                        </TableRow>
                    </TableHead>
                    <TableBody>
                        {teams.map(t => {
                            const doc = doctors.find(d => d.id === t.doctorId);
                            const pts = patients.filter(p => p.teamId === t.teamId);
                            return (
                                <TableRow key={t.teamId}>
                                    <TableCell>{t.teamName}</TableCell>
                                    <TableCell>
                                        {doc ? `${doc.firstName} ${doc.lastName}` : <em>Nije dodijeljen</em>}
                                    </TableCell>
                                    <TableCell>
                                        {pts.length === 0 ? (
                                            <em>Nema pacijenata</em>
                                        ) : (
                                            <>
                                                {pts.slice(0, 8).map((p) => (
                                                    <Chip
                                                        key={p.id}
                                                        label={`${p.firstName} ${p.lastName}`}
                                                        size="small"
                                                        sx={{ mr: 0.5, mb: 0.5 }}
                                                    />
                                                ))}

                                                {pts.length > 8 && (
                                                    <Chip
                                                        label={`...`}
                                                        size="small"
                                                        variant="outlined"
                                                        sx={{ mr: 0.5, mb: 0.5 }}
                                                    />
                                                )}
                                            </>
                                        )}
                                    </TableCell>
                                </TableRow>
                            );
                        })}
                    </TableBody>
                </Table>
            </TableContainer>
        </Box>
    );
}

//CRUD
function CrudTable({ title, columns, rows, onAdd, onEdit, onDelete }) {
    const [page, setPage] = useState(0);
    const [rowsPerPage, setRowsPerPage] = useState(10);

    const [sortBy, setSortBy] = useState(null);
    const [sortDirection, setSortDirection] = useState("asc");

    const handleSort = (key) => {
        if (sortBy === key) {
            setSortDirection((prev) =>
                prev === "asc" ? "desc" : "asc"
            );
        } else {
            setSortBy(key);
            setSortDirection("asc");
        }

        setPage(0);
    };

    const sortedRows = [...rows].sort((a, b) => {
        if (!sortBy) return 0;

        const aValue = a[sortBy];
        const bValue = b[sortBy];

        if (aValue == null) return 1;
        if (bValue == null) return -1;

        const comparison = String(aValue).localeCompare(
            String(bValue),
            "bs",
            {
                numeric: true,
                sensitivity: "base",
            }
        );

        return sortDirection === "asc"
            ? comparison
            : -comparison;
    });

    const paginatedRows =
        rowsPerPage === -1
            ? sortedRows
            : sortedRows.slice(
                page * rowsPerPage,
                page * rowsPerPage + rowsPerPage
            );

    const handleChangePage = (_, newPage) => {
        setPage(newPage);
    };

    const handleChangeRowsPerPage = (event) => {
        setRowsPerPage(parseInt(event.target.value, 10));
        setPage(0);
    };

    return (
        <Box>
            <Box
                display="flex"
                justifyContent="space-between"
                alignItems="center"
                mb={2}
            >
                <Typography variant="h5">
                    {title}
                </Typography>

                <Button
                    variant="contained"
                    startIcon={<AddIcon />}
                    onClick={onAdd}
                >
                    Dodaj
                </Button>
            </Box>

            <TableContainer component={Paper}>
                <Table size="small">
                    <TableHead>
                        <TableRow>
                            {columns.map((c) => (
                                <TableCell key={c.key}>
                                    <TableSortLabel
                                        active={sortBy === c.key}
                                        direction={
                                            sortBy === c.key
                                                ? sortDirection
                                                : "asc"
                                        }
                                        onClick={() =>
                                            handleSort(c.key)
                                        }
                                    >
                                        {c.label}
                                    </TableSortLabel>
                                </TableCell>
                            ))}

                            <TableCell align="right">
                                Akcije
                            </TableCell>
                        </TableRow>
                    </TableHead>

                    <TableBody>
                        {rows.length === 0 && (
                            <TableRow>
                                <TableCell
                                    colSpan={columns.length + 1}
                                    align="center"
                                >
                                    <em>Nema podataka</em>
                                </TableCell>
                            </TableRow>
                        )}

                        {paginatedRows.map((row, i) => (
                            <TableRow
                                key={row.id ?? row.teamId ?? i}
                                hover
                            >
                                {columns.map((c) => (
                                    <TableCell key={c.key}>
                                        {c.render
                                            ? c.render(row)
                                            : row[c.key]}
                                    </TableCell>
                                ))}

                                <TableCell align="right">
                                    <Tooltip title="Uredi">
                                        <IconButton
                                            size="small"
                                            onClick={() => onEdit(row)}
                                        >
                                            <EditIcon fontSize="small" />
                                        </IconButton>
                                    </Tooltip>

                                    <Tooltip title="Obriši">
                                        <IconButton
                                            size="small"
                                            color="error"
                                            onClick={() =>
                                                onDelete(row)
                                            }
                                        >
                                            <DeleteIcon fontSize="small" />
                                        </IconButton>
                                    </Tooltip>
                                </TableCell>
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>

                {rows.length > 0 && (
                    <TablePagination
                        component="div"
                        rowsPerPageOptions={[
                            10,
                            25,
                            50,
                            { label: "Svi", value: -1 },
                        ]}
                        count={rows.length}
                        rowsPerPage={rowsPerPage}
                        page={page}
                        onPageChange={handleChangePage}
                        onRowsPerPageChange={
                            handleChangeRowsPerPage
                        }
                        labelRowsPerPage="Broj po stranici:"
                        labelDisplayedRows={({
                            from,
                            to,
                            count,
                        }) =>
                            `${from}–${to} od ${count}`
                        }
                    />
                )}
            </TableContainer>
        </Box>
    );
}

function AdminPage() {
    const [currentView, setCurrentView] = useState(VIEWS.SUMMARY);
    const [doctors, setDoctors] = useState([]);
    const [nurses, setNurses] = useState([]);
    const [patients, setPatients] = useState([]);
    const [teams, setTeams] = useState([]);
    const [summary, setSummary] = useState(null);

    const [dialog, setDialog] = useState({ open: false, type: null, mode: "create", data: null });
    const [formData, setFormData] = useState({});
    const [confirmDelete, setConfirmDelete] = useState({ open: false, type: null, item: null });

    const { logout } = useAuth();
    const { showSnackbar } = useSnackbar();
    const navigate = useNavigate();

    const fetchData = useCallback(async () => {
        try {
            const [d, n, p, t, s] = await Promise.all([
                getDoctors(), getNurses(), getPatients(), getTeams(), getAdminSummary()
            ]);
            setDoctors(d);
            setNurses(n);
            setPatients(p);
            setTeams(t);
            setSummary(s);
        } catch (err) {
            console.error("Greška pri učitavanju", err);
            showSnackbar("Greška pri učitavanju podataka", "error");
        }
    }, [showSnackbar]);

    useEffect(() => { fetchData(); }, [fetchData]);

    const handleLogout = async () => {
        try { await authService.logout(); } catch { }
        logout();
        navigate("/login");
    };

    const handleNav = (view) => {
        if (view === null) { handleLogout(); return; }
        setCurrentView(view);
    };

    const handleFieldChange = (e) => {
        const { name, value } = e.target;
        setFormData(prev => ({ ...prev, [name]: value }));
    };

    const openDialog = (type, mode, data = null) => {
        const defaults = { doctors: emptyDoctor, nurses: emptyNurse, patients: emptyPatient, teams: emptyTeam };
        setFormData(data ? { ...data } : { ...defaults[type] });
        setDialog({ open: true, type, mode, data });
    };

    const closeDialog = () => setDialog({ open: false, type: null, mode: "create", data: null });

    const handleSave = async () => {
        const { type, mode, data } = dialog;
        try {
            if (type === "doctors") {
                const payload = {
                    ...formData,
                    teamId: formData.teamId || null,
                };
                if (mode === "create") await registerDoctor(payload);
                else await updateDoctor(data.id, payload);
            } else if (type === "nurses") {
                const payload = { ...formData, teamId: formData.teamId || null };
                if (mode === "create") await registerNurse(payload);
                else await updateNurse(data.id, payload);
            } else if (type === "patients") {
                const payload = { ...formData, teamId: formData.teamId || null };
                if (mode === "create") await registerPatient(payload);
                else await updatePatient(data.id, payload);
            } else if (type === "teams") {
                if (mode === "create") await createTeam(formData);
                else await updateTeam(data.teamId, formData);
            }
            showSnackbar(mode === "create" ? "Uspjesno dodato" : "Uspjesno azurirano", "success");
            closeDialog();
            fetchData();
        } catch (err) {
            showSnackbar("Greska pri sacuvavanju", "error");
        }
    };

    const handleDeleteConfirm = async () => {
        const { type, item } = confirmDelete;
        try {
            if (type === "doctors") await deleteDoctor(item.id);
            else if (type === "nurses") await deleteNurse(item.id);
            else if (type === "patients") await deletePatient(item.id);
            else if (type === "teams") await deleteTeam(item.teamId);
            showSnackbar("Uspjesno obrisano", "success");
            setConfirmDelete({ open: false, type: null, item: null });
            fetchData();
        } catch (err) {
            showSnackbar("Greska pri brisanju", "error");
            setConfirmDelete({ open: false, type: null, item: null });
        }
    };

    const teamName = (teamId) => teams.find(t => t.teamId === teamId)?.teamName ?? "—";

    //columns
    const doctorCols = [
        { key: "id", label: "ID" },
        { key: "firstName", label: "Ime" },
        { key: "lastName", label: "Prezime" },
        { key: "jmb", label: "Jmb" },
        { key: "username", label: "Korisničko ime" },
        { key: "specialization", label: "Specijalnost" },
        { key: "teamId", label: "Tim", render: r => teamName(r.teamId) },
    ];
    const nurseCols = [
        { key: "id", label: "ID" },
        { key: "firstName", label: "Ime" },
        { key: "lastName", label: "Prezime" },
        { key: "jmb", label: "Jmb" },
        { key: "username", label: "Korisničko ime" },
        { key: "teamId", label: "Tim", render: r => teamName(r.teamId) },
    ];
    const patientCols = [
        { key: "id", label: "ID" },
        { key: "firstName", label: "Ime" },
        { key: "lastName", label: "Prezime" },
        { key: "jmb", label: "Jmb" },
        { key: "pioNumber", label: "PIO Karton" },
        { key: "phoneNumber", label: "Telefon"},
        { key: "address", label: "Adresa stanovanja"},
        { key: "teamId", label: "Tim", render: r => teamName(r.teamId) },
    ];
    const teamCols = [
        { key: "teamId", label: "ID" },
        { key: "teamName", label: "Naziv tima" },
        {
            key: "doctorId", label: "Doktor", render: r => {
                const d = doctors.find(d => d.id === r.doctorId);
                return d ? `${d.firstName} ${d.lastName}` : "—";
            }
        },
    ];

    //dialog
    const renderFormFields = () => {
        const { type } = dialog;
        if (type === "doctors") return (
            <Box display="flex" flexDirection="column" gap={2}>
                <Field label="Ime" name="firstName" value={formData.firstName} onChange={handleFieldChange} required />
                <Field label="Prezime" name="lastName" value={formData.lastName} onChange={handleFieldChange} required />
                <Field label="JMB" name="jmb" value={formData.jmb} onChange={handleFieldChange} required />
                <Field label="Korisničko ime" name="username" value={formData.username} onChange={handleFieldChange} required />
                {dialog.mode === "create" &&
                    <Field label="Lozinka" name="password" value={formData.password} onChange={handleFieldChange} type="password" required />}
                {dialog.mode === "edit" &&
                    <Field label="Nova lozinka (ostavi prazno da zadržiš staru)" name="password" value={formData.password} onChange={handleFieldChange} type="password" />}
                <Field label="Specijalnost" name="specialization" value={formData.specialization} onChange={handleFieldChange} required />
                <TeamSelect value={formData.teamId} onChange={handleFieldChange} teams={teams} />
            </Box>
        );
        if (type === "nurses") return (
            <Box display="flex" flexDirection="column" gap={2}>
                <Field label="Ime" name="firstName" value={formData.firstName} onChange={handleFieldChange} required />
                <Field label="Prezime" name="lastName" value={formData.lastName} onChange={handleFieldChange} required />
                <Field label="JMB" name="jmb" value={formData.jmb} onChange={handleFieldChange} required />
                <Field label="Korisničko ime" name="username" value={formData.username} onChange={handleFieldChange} required />
                {dialog.mode === "create" &&
                    <Field label="Lozinka" name="password" value={formData.password} onChange={handleFieldChange} type="password" required />}
                {dialog.mode === "edit" &&
                    <Field label="Nova lozinka (ostavi prazno da zadržiš staru)" name="password" value={formData.password} onChange={handleFieldChange} type="password" />}
                <TeamSelect value={formData.teamId} onChange={handleFieldChange} teams={teams} />
            </Box>
        );
        if (type === "patients") return (
            <Box display="flex" flexDirection="column" gap={2}>
                <Field label="Ime" name="firstName" value={formData.firstName} onChange={handleFieldChange} required />
                <Field label="Prezime" name="lastName" value={formData.lastName} onChange={handleFieldChange} required />
                <Field label="JMB" name="jmb" value={formData.jmb} onChange={handleFieldChange} required />
                <Field label="PIO Karton" name="pioNumber" value={formData.pioNumber} onChange={handleFieldChange} required />
                <Field label="Telefon" name="phoneNumber" value={formData.phoneNumber} onChange={handleFieldChange} />
                <Field label="Adresa stanovanja" name="address" value={formData.address} onChange={handleFieldChange} required />
                <TeamSelect value={formData.teamId} onChange={handleFieldChange} teams={teams} label="Tim *" />
            </Box>
        );
        if (type === "teams") return (
            <Box display="flex" flexDirection="column" gap={2}>
                <Field label="Naziv tima" name="teamName" value={formData.teamName} onChange={handleFieldChange} required />
            </Box>
        );
    };

    const dialogTitles = {
        doctors: { create: "Dodaj doktora", edit: "Uredi doktora" },
        nurses: { create: "Dodaj sestru", edit: "Uredi sestru" },
        patients: { create: "Dodaj pacijenta", edit: "Uredi pacijenta" },
        teams: { create: "Kreiraj tim", edit: "Uredi tim" },
    };

    //views
    const renderView = () => {
        switch (currentView) {
            case VIEWS.SUMMARY:
                return <SummaryView summary={summary} doctors={doctors} nurses={nurses} patients={patients} teams={teams} />;
            case VIEWS.DOCTORS:
                return <CrudTable title="Doktori" columns={doctorCols} rows={doctors}
                    onAdd={() => openDialog("doctors", "create")}
                    onEdit={r => openDialog("doctors", "edit", { ...r, password: "" })}
                    onDelete={r => setConfirmDelete({ open: true, type: "doctors", item: r })} />;
            case VIEWS.NURSES:
                return <CrudTable title="Sestre" columns={nurseCols} rows={nurses}
                    onAdd={() => openDialog("nurses", "create")}
                    onEdit={r => openDialog("nurses", "edit", { ...r, password: "" })}
                    onDelete={r => setConfirmDelete({ open: true, type: "nurses", item: r })} />;
            case VIEWS.PATIENTS:
                return <CrudTable title="Pacijenti" columns={patientCols} rows={patients}
                    onAdd={() => openDialog("patients", "create")}
                    onEdit={r => openDialog("patients", "edit", r)}
                    onDelete={r => setConfirmDelete({ open: true, type: "patients", item: r })} />;
            case VIEWS.TEAMS:
                return <CrudTable title="Timovi" columns={teamCols} rows={teams}
                    onAdd={() => openDialog("teams", "create")}
                    onEdit={r => openDialog("teams", "edit", r)}
                    onDelete={r => setConfirmDelete({ open: true, type: "teams", item: r })} />;
            default:
                return null;
        }
    };

    return (
        <Box sx={{ display: "flex" }}>
            <Drawer
                variant="permanent"
                anchor="left"
                sx={{ width: 220, flexShrink: 0, "& .MuiDrawer-paper": { width: 220, boxSizing: "border-box" } }}
            >
                <Box sx={{ p: 2, borderBottom: "1px solid #e0e0e0" }}>
                    <Typography variant="subtitle1" fontWeight={700}>eMedical Admin</Typography>
                </Box>
                <List dense>
                    {navItems.map(({ label, view }) => (
                        <ListItem key={label} disablePadding>
                            <ListItemButton
                                selected={currentView === view}
                                onClick={() => handleNav(view)}
                                sx={view === null ? { color: "error.main" } : {}}
                            >
                                <ListItemText primary={label} />
                            </ListItemButton>
                        </ListItem>
                    ))}
                </List>
            </Drawer>

            <Box component="main" sx={{ flexGrow: 1, p: 3, bgcolor: "#f5f5f5", minHeight: "100vh" }}>
                {renderView()}
            </Box>

            <Dialog open={dialog.open} onClose={closeDialog} maxWidth="sm" fullWidth>
                <DialogTitle>
                    {dialog.type && dialogTitles[dialog.type]?.[dialog.mode]}
                </DialogTitle>
                <DialogContent dividers sx={{ pt: 2 }}>
                    {renderFormFields()}
                </DialogContent>
                <DialogActions>
                    <Button onClick={closeDialog} variant="outlined">Odustani</Button>
                    <Button onClick={handleSave} variant="contained">
                        {dialog.mode === "create" ? "Dodaj" : "Sačuvaj"}
                    </Button>
                </DialogActions>
            </Dialog>

            <ConfirmDialog
                open={confirmDelete.open}
                title="Potvrdi brisanje"
                content="Da li ste sigurni da želite obrisati ovaj unos?"
                onConfirm={handleDeleteConfirm}
                onCancel={() => setConfirmDelete({ open: false, type: null, item: null })}
            />
        </Box>
    );
}

export default AdminPage;
